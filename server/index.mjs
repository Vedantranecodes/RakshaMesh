import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { canonicalCapsulePayload, createPlaybook, openDatabase, DEMO_PASSWORDS } from './db.mjs';
import {
  applySecurityHeaders,
  decryptAtRest,
  encryptAtRest,
  generateOpaqueToken,
  openRecipientEnvelope,
  parseCookies,
  readJsonBody,
  sanitizeText,
  sha256Hex,
  signPayloadEcdsa,
  verifyPassword,
  verifyPayloadEcdsa,
} from './security.mjs';
import { allowlistIncidentDraft, redactFreeText, scanProseSensitivity } from './privacy.mjs';
import { inferTelemetryFromDraft, scoreTelemetryAnomaly } from './anomaly.mjs';
import { parseSbomDocument } from './sbom.mjs';

const SESSION_COOKIE = 'rakshamesh_sid';
const SESSION_TTL_MS = 8 * 60 * 60 * 1000;
const DIST_DIR = path.resolve(process.cwd(), 'dist');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

export function createRakshaMeshServer(options = {}) {
  const ctx = openDatabase(options.dataDir);
  const { db, vaultKey, getOrgKeys, sealEnvelopesForIncident, seedDatabase, getMeta, setMeta } = ctx;
  const loginAttempts = new Map(); // ip -> { count, windowStart }
  const isHttps = Boolean(options.isHttps);

  function isRequestHttps(req) {
    if (isHttps) return true;
    const xfProto = String(req?.headers?.['x-forwarded-proto'] ?? '').split(',')[0].trim().toLowerCase();
    return xfProto === 'https';
  }

  function json(res, status, body, extraHeaders = {}, reqIsHttps = isHttps) {
    applySecurityHeaders(res, reqIsHttps);
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', ...extraHeaders });
    res.end(JSON.stringify(body));
  }

  function makeId(prefix) {
    return `${prefix}-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
  }

  function logActivity(item) {
    db.prepare('INSERT INTO activity (id, timestamp, payload_json) VALUES (?, ?, ?)').run(
      item.id,
      item.timestamp,
      JSON.stringify(item),
    );
  }

  function getOrgs() {
    return db
      .prepare('SELECT id, code, name, short_name AS shortName, role, sector, tier, location, key_id AS keyId, node_status AS nodeStatus, accent FROM orgs ORDER BY id')
      .all()
      .sort((a, b) => {
        const order = { 'cc-01': 0, 'sup-a': 1, 'sup-b': 2, 'sup-c': 3 };
        return (order[a.id] ?? 9) - (order[b.id] ?? 9);
      });
  }

  function getOrg(id) {
    return getOrgs().find((o) => o.id === id);
  }

  function getSessionOrg(req) {
    const cookies = parseCookies(req.headers.cookie);
    const token = cookies[SESSION_COOKIE];
    if (!token) return null;
    const tokenHash = sha256Hex(token);
    const row = db.prepare('SELECT * FROM sessions WHERE token_hash = ?').get(tokenHash);
    if (!row) return null;
    if (new Date(row.expires_at).getTime() <= Date.now()) {
      db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
      return null;
    }
    const org = getOrg(row.org_id);
    return org ? { org, tokenHash } : null;
  }

  function checkRateLimit(ip) {
    const now = Date.now();
    const rec = loginAttempts.get(ip);
    if (!rec || now - rec.windowStart > 60_000) {
      loginAttempts.set(ip, { count: 1, windowStart: now });
      return true;
    }
    if (rec.count >= 25) return false;
    rec.count += 1;
    return true;
  }

  function buildBootstrapState(activeOrg) {
    const orgs = getOrgs();
    const components = db
      .prepare('SELECT payload_json FROM components ORDER BY id')
      .all()
      .map((r) => JSON.parse(r.payload_json));

    const incidents = db
      .prepare('SELECT id, payload_json FROM incidents ORDER BY created_at DESC')
      .all()
      .map((r) => {
        const inc = JSON.parse(r.payload_json);
        const envRow = db
          .prepare('SELECT envelope_json FROM capsule_envelopes WHERE incident_id = ? AND recipient_org_id = ?')
          .get(inc.id, activeOrg.id);
        const recipientRows = db
          .prepare('SELECT recipient_org_id FROM capsule_envelopes WHERE incident_id = ?')
          .all(inc.id);
        return {
          ...inc,
          hasRecipientEnvelope: Boolean(envRow),
          envelopeRecipients: recipientRows.map((x) => x.recipient_org_id),
          envelopeScheme: envRow ? JSON.parse(envRow.envelope_json).scheme : undefined,
        };
      });

    const syncQueue = db
      .prepare('SELECT payload_json FROM sync_queue ORDER BY created_at DESC')
      .all()
      .map((r) => JSON.parse(r.payload_json));

    const activity = db
      .prepare('SELECT payload_json FROM activity ORDER BY timestamp DESC LIMIT 80')
      .all()
      .map((r) => JSON.parse(r.payload_json));

    const keyRows = db.prepare('SELECT org_id, key_id, ecdsa_public_jwk FROM org_keys').all();
    const keys = {};
    for (const kr of keyRows) {
      keys[kr.org_id] = {
        orgId: kr.org_id,
        keyId: kr.key_id,
        algorithm: 'ECDSA P-256 / SHA-256',
        mode: 'webcrypto-ecdsa-p256',
        publicKeyJwk: JSON.parse(kr.ecdsa_public_jwk),
      };
    }

    return {
      user: activeOrg,
      orgs,
      components,
      incidents,
      syncQueue,
      activity,
      keys,
      lastSyncedAt: getMeta('lastSyncedAt', new Date().toISOString()),
      exportCount: Number(getMeta('exportCount', '0')),
      simulateSyncFailure: getMeta('simulateOutage', 'false') === 'true',
      securityPosture: {
        enclaveVaultEncryption: 'AES-256-GCM (server-side isolated)',
        recipientEnvelopes: 'ECDH-P256 + HKDF-SHA256 + AES-256-GCM',
        authModel: 'Salted scrypt + HttpOnly SameSite=Strict session cookie',
        cspPolicy: "Strict HTTP header (no 'unsafe-inline')",
        databaseEngine: 'SQLite (WAL mode)',
      },
    };
  }

  function nextIncidentId() {
    const rows = db.prepare('SELECT id FROM incidents').all();
    const max = rows.reduce((acc, r) => {
      const m = r.id.match(/(\d+)$/);
      return m ? Math.max(acc, parseInt(m[1], 10)) : acc;
    }, 142);
    return `INC-2026-${String(max + 1).padStart(4, '0')}`;
  }

  function serveStatic(req, res, urlPath) {
    if (!fs.existsSync(DIST_DIR)) {
      json(res, 404, { error: 'Frontend build (dist/) not found. Run npm run build first.' });
      return;
    }
    const cleanPath = path.normalize(urlPath).replace(/^(\.\.(\/|\\|$))+/, '');
    let filePath = path.join(DIST_DIR, cleanPath === '/' ? 'index.html' : cleanPath);
    if (!filePath.startsWith(DIST_DIR)) {
      json(res, 403, { error: 'Forbidden path' });
      return;
    }
    if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      filePath = path.join(DIST_DIR, 'index.html');
    }
    const ext = path.extname(filePath).toLowerCase();
    applySecurityHeaders(res, isRequestHttps(req));
    res.setHeader('Content-Type', MIME[ext] || 'application/octet-stream');
    if (ext === '.html') {
      res.setHeader('Cache-Control', 'no-cache');
    } else {
      res.setHeader('Cache-Control', 'public, max-age=3600');
    }
    fs.createReadStream(filePath).pipe(res);
  }

  async function handleApi(req, res, pathname, method) {
    const reqIsHttps = isRequestHttps(req);
    // Dedicated container liveness check (stays 200 even when relay outage is simulated)
    if (pathname === '/api/live' && method === 'GET') {
      return json(res, 200, { status: 'alive', timestamp: new Date().toISOString() }, {}, reqIsHttps);
    }

    // Public relay health endpoint (reflects simulated outage for demo purposes)
    if (pathname === '/api/health' && method === 'GET') {
      const outage = getMeta('simulateOutage', 'false') === 'true';
      return json(res, outage ? 503 : 200, {
        status: outage ? 'degraded' : 'ok',
        relayOutageSimulated: outage,
        engine: 'node:sqlite + node:crypto',
        timestamp: new Date().toISOString(),
      }, {}, reqIsHttps);
    }

    // Public list of demo org identities (no secrets) so Sign-In modal can render options
    if (pathname === '/api/auth/orgs' && method === 'GET') {
      return json(res, 200, {
        orgs: getOrgs(),
        demoHint: 'Unclassified hackathon demo passcodes are printed in README.md and the sign-in dialog.',
      });
    }

    // Strict same-origin check on state-changing requests (defense-in-depth CSRF protection)
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
      const origin = req.headers.origin;
      const host = req.headers.host;
      if (origin && host) {
        try {
          const parsedOrigin = new URL(origin);
          if (parsedOrigin.host !== host && !options.allowAnyOrigin) {
            return json(res, 403, { error: 'Cross-origin state-changing request rejected.' });
          }
        } catch {
          return json(res, 403, { error: 'Invalid Origin header.' });
        }
      }
    }

    if (pathname === '/api/auth/login' && method === 'POST') {
      const ip = req.socket.remoteAddress || 'local';
      if (!checkRateLimit(ip)) {
        return json(res, 429, { error: 'Too many sign-in attempts. Please wait a minute.' });
      }
      const body = await readJsonBody(req);
      const orgId = sanitizeText(body.orgId, 20);
      const password = typeof body.password === 'string' ? body.password : '';
      const user = db.prepare('SELECT * FROM users WHERE org_id = ?').get(orgId);
      if (!user || !verifyPassword(password, user.password_hash)) {
        return json(res, 401, { error: 'Invalid organisation credentials.' });
      }
      const rawToken = generateOpaqueToken();
      const tokenHash = sha256Hex(rawToken);
      const now = new Date();
      const exp = new Date(now.getTime() + SESSION_TTL_MS);
      db.prepare('INSERT INTO sessions (token_hash, org_id, created_at, expires_at) VALUES (?, ?, ?, ?)').run(
        tokenHash,
        orgId,
        now.toISOString(),
        exp.toISOString(),
      );
      const cookie = `${SESSION_COOKIE}=${encodeURIComponent(rawToken)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}${reqIsHttps ? '; Secure' : ''}`;
      const org = getOrg(orgId);
      return json(res, 200, { user: org, state: buildBootstrapState(org) }, { 'Set-Cookie': cookie }, reqIsHttps);
    }

    if (pathname === '/api/auth/logout' && method === 'POST') {
      const session = getSessionOrg(req);
      if (session) {
        db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(session.tokenHash);
      }
      const clearCookie = `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${reqIsHttps ? '; Secure' : ''}`;
      return json(res, 200, { ok: true }, { 'Set-Cookie': clearCookie }, reqIsHttps);
    }

    // All remaining /api/* routes REQUIRE a verified server session cookie
    const session = getSessionOrg(req);
    if (!session) {
      return json(res, 401, { error: 'Authentication required. Sign in to an organisation first.' });
    }
    const { org: activeOrg } = session;

    if (pathname === '/api/bootstrap' && method === 'GET') {
      return json(res, 200, buildBootstrapState(activeOrg));
    }

    // Server-side hybrid privacy preview endpoint (regex + heuristic prose scanner)
    if (pathname === '/api/privacy/scan' && method === 'POST') {
      const body = await readJsonBody(req);
      const draft = allowlistIncidentDraft(body);
      const extraSecrets = [
        { value: draft.affectedAssetInternal, token: '[REDACTED-ASSET]' },
        { value: draft.internalHostIp, token: '[REDACTED-IP]' },
        { value: draft.operatorBadge, token: '[REDACTED-OPERATOR]' },
        { value: draft.facilityBay, token: '[REDACTED-FACILITY]' },
      ];
      const titleRes = redactFreeText(draft.title, extraSecrets, draft.customBlocklist);
      const summaryRes = redactFreeText(draft.summary, extraSecrets, draft.customBlocklist);
      const findings = [
        ...scanProseSensitivity(titleRes.sanitized),
        ...scanProseSensitivity(summaryRes.sanitized),
      ];
      return json(res, 200, {
        redactedTitle: titleRes.sanitized,
        redactedSummary: summaryRes.sanitized,
        inlineReplacements: titleRes.replacements + summaryRes.replacements,
        findings,
        reviewRequired: findings.length > 0,
      });
    }

    // Anomaly scoring endpoint
    if (pathname === '/api/anomaly/score' && method === 'POST') {
      const body = await readJsonBody(req);
      const draft = allowlistIncidentDraft(body);
      const analysis = scoreTelemetryAnomaly(inferTelemetryFromDraft(draft));
      return json(res, 200, analysis);
    }

    // Create redacted, signed, ECDH-sealed incident capsule (Suppliers ONLY — CC cannot fabricate supplier reports)
    if (pathname === '/api/incidents' && method === 'POST') {
      if (activeOrg.role !== 'supplier') {
        return json(res, 403, { error: 'Only supplier organisations can originate incident capsules.' });
      }
      const body = await readJsonBody(req);
      const draft = allowlistIncidentDraft(body);
      if (draft.title.length < 6 || draft.summary.length < 20 || draft.indicatorValue.length < 4) {
        return json(res, 400, { error: 'Event title (min 6), summary (min 20), and indicator value (min 4) are required.' });
      }

      const cmpRow = db.prepare('SELECT payload_json FROM components WHERE id = ?').get(draft.componentId);
      if (!cmpRow) return json(res, 404, { error: 'Referenced component passport not found.' });
      const component = JSON.parse(cmpRow.payload_json);

      const extraSecrets = [
        { value: draft.affectedAssetInternal, token: '[REDACTED-ASSET]' },
        { value: draft.internalHostIp, token: '[REDACTED-IP]' },
        { value: draft.operatorBadge, token: '[REDACTED-OPERATOR]' },
        { value: draft.facilityBay, token: '[REDACTED-FACILITY]' },
      ];
      const titleRed = redactFreeText(draft.title, extraSecrets, draft.customBlocklist);
      const sumRed = redactFreeText(draft.summary, extraSecrets, draft.customBlocklist);
      const noteRed = redactFreeText(draft.indicatorNote, extraSecrets, draft.customBlocklist);

      const findings = [
        ...scanProseSensitivity(titleRed.sanitized),
        ...scanProseSensitivity(sumRed.sanitized),
        ...scanProseSensitivity(noteRed.sanitized),
      ];
      if (findings.length > 0 && !draft.privacyReviewConfirmed) {
        return json(res, 422, {
          error: 'Human privacy review required: unrecognised potential sensitive terms detected in prose.',
          findings,
        });
      }

      const now = new Date().toISOString();
      const newId = nextIncidentId();
      const isQueued = Boolean(body.queueOffline);
      const syncState = isQueued ? 'pending' : 'synced';
      const totalInline = titleRed.replacements + sumRed.replacements + noteRed.replacements;

      const rawFields = [
        { field: 'assetTag', label: 'Internal Asset Tag', reason: 'Facility hostname & asset topology masking', originalValue: draft.affectedAssetInternal, redactedValue: draft.affectedAssetAlias },
        { field: 'managementIp', label: 'Internal Management IP', reason: 'Private network addressing removed', originalValue: draft.internalHostIp, redactedValue: '[REDACTED-IP]' },
        { field: 'operatorId', label: 'Reporting Operator ID', reason: 'Personal identifier scrubbing', originalValue: draft.operatorBadge, redactedValue: '[REDACTED-OPERATOR]' },
        { field: 'facilityLocation', label: 'Facility Location', reason: 'Physical site anonymity', originalValue: draft.facilityBay, redactedValue: '[REDACTED-FACILITY]' },
      ];

      const manifestHash = sha256Hex(
        JSON.stringify(rawFields.map((f) => ({ field: f.field, reason: f.reason, out: f.redactedValue }))),
      );
      const suffixMap = { 'sup-a': '#KAV-74', 'sup-b': '#BPE-92', 'sup-c': '#SDW-41' };
      const reporterAlias = `Tier-1 Supplier (Anonymised · Hash ${suffixMap[activeOrg.id] ?? '#SUP'})`;
      const anomalyAnalysis = scoreTelemetryAnomaly(inferTelemetryFromDraft(draft));

      const partnerWarnings = component.deployments
        .map((d) => d.supplierId)
        .filter((sid) => sid !== activeOrg.id)
        .map((pid) => {
          const dep = component.deployments.find((d) => d.supplierId === pid);
          return {
            supplierId: pid,
            componentId: component.id,
            reason: `Shares ${component.name} ${component.version} across ${dep?.unitCount ?? 1} deployed units (${dep?.environment ?? 'production'}).`,
            issuedAt: now,
            status: 'pending',
          };
        });

      const publicCapsule = {
        id: newId,
        capsuleHash: sha256Hex(`${newId}:${manifestHash}:${now}`),
        title: titleRed.sanitized,
        summary: sumRed.sanitized,
        eventType: draft.eventType,
        severity: draft.severity,
        status: 'triage',
        tlp: 'TLP:AMBER',
        componentId: component.id,
        originOrgId: activeOrg.id,
        reporterAlias,
        affectedAssetAlias: draft.affectedAssetAlias,
        detectedAt: now,
        updatedAt: now,
        syncState,
        anomalyAnalysis,
        redactionStatus: {
          policyName: 'RM-PRIV-STRICT v2.2',
          redactedFieldCount: rawFields.length + totalInline,
          piiRemoved: true,
          topologyMasked: true,
          humanReviewed: true,
          manifestHash,
          fields: rawFields.map((f) => ({
            field: f.field,
            label: f.label,
            reason: f.reason,
            redactedValue: f.redactedValue,
          })),
        },
        indicators: [
          {
            id: makeId('ind'),
            type: draft.indicatorType,
            value: draft.indicatorValue,
            confidence: 'high',
            note: noteRed.sanitized || 'Reported during defensive integrity check.',
            redacted: false,
          },
        ],
        partnerWarnings,
        timeline: [
          { id: makeId('tl'), timestamp: now, actor: `${activeOrg.shortName} Local Sensor`, actorOrgId: activeOrg.id, kind: 'detection', message: `Suspicious defensive event submitted for ${component.name} ${component.version}.`, syncState },
          { id: makeId('tl'), timestamp: now, actor: 'RakshaMesh Hybrid Privacy Gate', actorOrgId: activeOrg.id, kind: 'redaction', message: `${rawFields.length} fields vaulted in AES-256-GCM enclave; ${totalInline} inline tokens scrubbed; human review ${findings.length > 0 ? 'confirmed' : 'passed clean'}.`, syncState },
          { id: makeId('tl'), timestamp: now, actor: `Signing Enclave (${activeOrg.keyId})`, actorOrgId: activeOrg.id, kind: 'signature', message: 'Capsule signed (ECDSA P-256) and sealed with per-recipient ECDH envelopes.', syncState },
          ...(partnerWarnings.length > 0
            ? [{ id: makeId('tl'), timestamp: now, actor: 'NDCCC Graph Correlator', actorOrgId: 'cc-01', kind: 'warning', message: `Automated alerts issued for ${partnerWarnings.map((w) => getOrg(w.supplierId)?.shortName ?? w.supplierId).join(' and ')}.`, syncState }]
            : []),
        ],
        playbook: createPlaybook(['ev-1', 'ev-2', ...(partnerWarnings.length > 0 ? ['not-1'] : [])], now),
      };

      const originKeys = getOrgKeys(activeOrg.id);
      const canonical = canonicalCapsulePayload(publicCapsule);
      publicCapsule.signature = {
        algorithm: 'ECDSA P-256 / SHA-256',
        keyId: originKeys.keyId,
        signerOrgId: activeOrg.id,
        signerDisplayName: `${activeOrg.name} (Signing Enclave)`,
        signedAt: now,
        payloadDigest: sha256Hex(canonical),
        signatureValue: signPayloadEcdsa(canonical, originKeys.ecdsaPrivatePem),
        publicKeyJwk: originKeys.ecdsaPublicJwk,
        mode: 'webcrypto-ecdsa-p256',
        verified: true,
      };

      db.prepare(`
        INSERT INTO incidents (id, origin_org_id, component_id, sync_state, status, payload_json, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).run(newId, activeOrg.id, component.id, syncState, 'triage', JSON.stringify(publicCapsule), now, now);

      const encRaw = encryptAtRest(
        {
          originOrgId: activeOrg.id,
          originOrgName: activeOrg.name,
          affectedAssetInternal: draft.affectedAssetInternal,
          fields: rawFields.map((f) => ({ field: f.field, label: f.label, originalValue: f.originalValue })),
        },
        vaultKey,
      );
      db.prepare('INSERT INTO enclave_vault (incident_id, origin_org_id, ciphertext, created_at) VALUES (?, ?, ?, ?)').run(
        newId,
        activeOrg.id,
        encRaw,
        now,
      );

      sealEnvelopesForIncident(publicCapsule);

      // Update component signature status on integrity events
      if (draft.indicatorType === 'checksum_drift') {
        component.buildSignatureStatus = 'mismatch';
      } else if (draft.severity === 'critical' && component.buildSignatureStatus === 'verified') {
        component.buildSignatureStatus = 'review';
      }
      db.prepare('UPDATE components SET payload_json = ?, updated_at = ? WHERE id = ?').run(JSON.stringify(component), now, component.id);

      if (isQueued) {
        const qItem = {
          id: makeId('q'),
          kind: 'capsule_submit',
          incidentId: newId,
          label: `Submit redacted capsule ${newId} (${component.name})`,
          originOrgId: activeOrg.id,
          createdAt: now,
          payloadHash: publicCapsule.capsuleHash,
          retries: 0,
          status: 'pending',
        };
        db.prepare('INSERT INTO sync_queue (id, origin_org_id, incident_id, payload_json, created_at) VALUES (?, ?, ?, ?, ?)').run(
          qItem.id,
          qItem.originOrgId,
          qItem.incidentId,
          JSON.stringify(qItem),
          now,
        );
      } else {
        setMeta('lastSyncedAt', now);
      }

      logActivity({
        id: makeId('act'),
        timestamp: now,
        actor: activeOrg.shortName,
        category: 'incident',
        message: `Created redacted, signed & ECDH-sealed capsule ${newId} (anomaly score ${anomalyAnalysis.score}/100)${partnerWarnings.length > 0 ? ` — alerted ${partnerWarnings.map((w) => getOrg(w.supplierId)?.shortName).join(', ')}` : ''}.`,
        incidentId: newId,
        componentId: component.id,
      });

      return json(res, 201, { incidentId: newId, state: buildBootstrapState(activeOrg) });
    }

    // RBAC-enforced ORIGINATOR-ONLY raw enclave vault access
    const rawMatch = pathname.match(/^\/api\/incidents\/([^/]+)\/raw$/);
    if (rawMatch && method === 'GET') {
      const incidentId = decodeURIComponent(rawMatch[1]);
      const vaultRow = db.prepare('SELECT * FROM enclave_vault WHERE incident_id = ?').get(incidentId);
      if (!vaultRow) return json(res, 404, { error: 'Enclave record not found.' });
      if (vaultRow.origin_org_id !== activeOrg.id) {
        return json(res, 403, {
          error: `Access denied (RBAC): raw enclave fields for ${incidentId} belong solely to the originating supplier.`,
        });
      }
      const decrypted = decryptAtRest(vaultRow.ciphertext, vaultKey);
      return json(res, 200, decrypted);
    }

    // Per-recipient ECDH + AES-256-GCM envelope decryption
    const envMatch = pathname.match(/^\/api\/incidents\/([^/]+)\/decrypt-envelope$/);
    if (envMatch && method === 'POST') {
      const incidentId = decodeURIComponent(envMatch[1]);
      const envRow = db
        .prepare('SELECT envelope_json FROM capsule_envelopes WHERE incident_id = ? AND recipient_org_id = ?')
        .get(incidentId, activeOrg.id);
      if (!envRow) {
        return json(res, 403, {
          error: `Access denied: ${activeOrg.shortName} is not an authorised recipient of capsule ${incidentId}.`,
        });
      }
      const env = JSON.parse(envRow.envelope_json);
      const myKeys = getOrgKeys(activeOrg.id);
      const plaintext = openRecipientEnvelope(env, myKeys.ecdhPrivatePem, activeOrg.id);
      return json(res, 200, {
        scheme: env.scheme,
        recipientOrgId: activeOrg.id,
        keyId: myKeys.keyId,
        decryptedAt: new Date().toISOString(),
        payload: plaintext,
      });
    }

    // Live server-side ECDSA verification (supports tamper test copy)
    const verifyMatch = pathname.match(/^\/api\/incidents\/([^/]+)\/verify$/);
    if (verifyMatch && method === 'POST') {
      const incidentId = decodeURIComponent(verifyMatch[1]);
      const row = db.prepare('SELECT payload_json FROM incidents WHERE id = ?').get(incidentId);
      if (!row) return json(res, 404, { error: 'Capsule not found.' });
      const body = await readJsonBody(req);
      const inc = JSON.parse(row.payload_json);
      const canonical = body.tamperTest
        ? `${canonicalCapsulePayload(inc)}::TAMPERED_BYTE`
        : canonicalCapsulePayload(inc);
      const recomputedDigest = sha256Hex(canonical);
      const digestMatches = recomputedDigest === inc.signature.payloadDigest;
      const sigOk = verifyPayloadEcdsa(canonical, inc.signature.signatureValue, inc.signature.publicKeyJwk);
      const valid = digestMatches && sigOk;
      return json(res, 200, {
        valid,
        digestMatches,
        recomputedDigest,
        tamperTest: Boolean(body.tamperTest),
        checkedAt: new Date().toISOString(),
        reason: body.tamperTest
          ? valid
            ? 'Unexpected pass'
            : 'Tamper detection succeeded: altering 1 byte invalidated the SHA-256 digest and ECDSA P-256 signature.'
          : valid
            ? 'Server verified ECDSA P-256 signature and SHA-256 digest against the signer public key.'
            : 'Verification failed: payload digest or signature mismatch.',
      });
    }

    // Update incident status
    const statusMatch = pathname.match(/^\/api\/incidents\/([^/]+)\/status$/);
    if (statusMatch && method === 'PATCH') {
      const incidentId = decodeURIComponent(statusMatch[1]);
      const body = await readJsonBody(req);
      const allowed = new Set(['triage', 'investigating', 'contained', 'resolved']);
      if (!allowed.has(body.status)) return json(res, 400, { error: 'Invalid status value.' });
      const row = db.prepare('SELECT payload_json FROM incidents WHERE id = ?').get(incidentId);
      if (!row) return json(res, 404, { error: 'Capsule not found.' });
      const inc = JSON.parse(row.payload_json);
      const now = new Date().toISOString();
      const prevStatus = inc.status;
      inc.status = body.status;
      inc.updatedAt = now;
      inc.timeline.push({ id: makeId('tl'), timestamp: now, actor: activeOrg.shortName, actorOrgId: activeOrg.id, kind: 'status', message: `Incident status updated from ${prevStatus.toUpperCase()} to ${body.status.toUpperCase()}.`, syncState: 'synced' });
      db.prepare('UPDATE incidents SET status = ?, payload_json = ?, updated_at = ? WHERE id = ?').run(inc.status, JSON.stringify(inc), now, incidentId);
      logActivity({ id: makeId('act'), timestamp: now, actor: activeOrg.shortName, category: 'incident', message: `Moved ${incidentId} to ${body.status.toUpperCase()}.`, incidentId });
      return json(res, 200, buildBootstrapState(activeOrg));
    }

    // Acknowledge partner alert (RBAC: only that supplier or CC)
    const ackMatch = pathname.match(/^\/api\/incidents\/([^/]+)\/ack$/);
    if (ackMatch && method === 'POST') {
      const incidentId = decodeURIComponent(ackMatch[1]);
      const body = await readJsonBody(req);
      const targetSupplierId = sanitizeText(body.supplierId, 20) || activeOrg.id;
      if (activeOrg.id !== targetSupplierId && activeOrg.role !== 'coordination_centre') {
        return json(res, 403, { error: 'Cannot acknowledge an alert on behalf of another supplier.' });
      }
      const row = db.prepare('SELECT payload_json FROM incidents WHERE id = ?').get(incidentId);
      if (!row) return json(res, 404, { error: 'Capsule not found.' });
      const inc = JSON.parse(row.payload_json);
      const now = new Date().toISOString();
      const targetOrg = getOrg(targetSupplierId);
      inc.partnerWarnings = inc.partnerWarnings.map((w) =>
        w.supplierId === targetSupplierId
          ? { ...w, status: 'acknowledged', acknowledgedAt: now, acknowledgedBy: `${targetOrg?.name ?? targetSupplierId} Duty Officer` }
          : w,
      );
      inc.updatedAt = now;
      inc.timeline.push({ id: makeId('tl'), timestamp: now, actor: targetOrg?.name ?? targetSupplierId, actorOrgId: targetSupplierId, kind: 'ack', message: `${targetOrg?.shortName ?? targetSupplierId} acknowledged shared-component alert and started verification.`, syncState: 'synced' });
      db.prepare('UPDATE incidents SET payload_json = ?, updated_at = ? WHERE id = ?').run(JSON.stringify(inc), now, incidentId);
      logActivity({ id: makeId('act'), timestamp: now, actor: targetOrg?.shortName ?? targetSupplierId, category: 'warning', message: `Acknowledged alert for ${incidentId}.`, incidentId, componentId: inc.componentId });
      return json(res, 200, buildBootstrapState(activeOrg));
    }

    // Playbook step toggle & note update
    const pbMatch = pathname.match(/^\/api\/incidents\/([^/]+)\/playbook$/);
    if (pbMatch && method === 'PATCH') {
      const incidentId = decodeURIComponent(pbMatch[1]);
      const body = await readJsonBody(req);
      const stepId = sanitizeText(body.stepId, 32);
      const row = db.prepare('SELECT payload_json FROM incidents WHERE id = ?').get(incidentId);
      if (!row) return json(res, 404, { error: 'Capsule not found.' });
      const inc = JSON.parse(row.payload_json);
      const step = inc.playbook.find((s) => s.id === stepId);
      if (!step) return json(res, 404, { error: 'Playbook step not found.' });
      const now = new Date().toISOString();
      if (typeof body.completed === 'boolean') {
        step.completed = body.completed;
        step.completedAt = body.completed ? now : undefined;
        step.completedBy = body.completed ? activeOrg.shortName : undefined;
        inc.timeline.push({ id: makeId('tl'), timestamp: now, actor: activeOrg.shortName, actorOrgId: activeOrg.id, kind: 'playbook', message: `${body.completed ? 'Completed' : 'Reopened'} playbook step: ${step.title}.`, syncState: 'synced' });
        logActivity({ id: makeId('act'), timestamp: now, actor: activeOrg.shortName, category: 'playbook', message: `${body.completed ? 'Completed' : 'Reopened'} "${step.title}" on ${incidentId}.`, incidentId });
      }
      if (typeof body.note === 'string') {
        step.note = sanitizeText(body.note, 300);
      }
      inc.updatedAt = now;
      db.prepare('UPDATE incidents SET payload_json = ?, updated_at = ? WHERE id = ?').run(JSON.stringify(inc), now, incidentId);
      return json(res, 200, buildBootstrapState(activeOrg));
    }

    // Export audit endpoint
    const expMatch = pathname.match(/^\/api\/incidents\/([^/]+)\/export-audit$/);
    if (expMatch && method === 'POST') {
      const incidentId = decodeURIComponent(expMatch[1]);
      const body = await readJsonBody(req);
      const format = ['JSON', 'Markdown', 'Print'].includes(body.format) ? body.format : 'JSON';
      const row = db.prepare('SELECT payload_json FROM incidents WHERE id = ?').get(incidentId);
      if (!row) return json(res, 404, { error: 'Capsule not found.' });
      const inc = JSON.parse(row.payload_json);
      const now = new Date().toISOString();
      const rep2 = inc.playbook.find((s) => s.id === 'rep-2');
      if (rep2 && !rep2.completed) {
        rep2.completed = true;
        rep2.completedAt = now;
        rep2.completedBy = activeOrg.shortName;
      }
      inc.timeline.push({ id: makeId('tl'), timestamp: now, actor: activeOrg.shortName, actorOrgId: activeOrg.id, kind: 'export', message: `Exported redacted structured incident summary (${format}).`, syncState: 'synced' });
      db.prepare('UPDATE incidents SET payload_json = ?, updated_at = ? WHERE id = ?').run(JSON.stringify(inc), now, incidentId);
      setMeta('exportCount', Number(getMeta('exportCount', '0')) + 1);
      logActivity({ id: makeId('act'), timestamp: now, actor: activeOrg.shortName, category: 'export', message: `Exported ${format} summary for ${incidentId}.`, incidentId });
      return json(res, 200, buildBootstrapState(activeOrg));
    }

    // Real CycloneDX / SPDX SBOM JSON upload & ingestion
    if (pathname === '/api/components/import-sbom' && method === 'POST') {
      if (activeOrg.role !== 'supplier') {
        return json(res, 403, { error: 'Only suppliers can upload SBOM component passports.' });
      }
      const doc = await readJsonBody(req, 524288);
      const imported = parseSbomDocument(doc, activeOrg);
      const now = new Date().toISOString();
      let added = 0;
      let merged = 0;

      for (const item of imported) {
        const existingRow = db.prepare('SELECT payload_json FROM components WHERE id = ?').get(item.id);
        if (existingRow) {
          const existing = JSON.parse(existingRow.payload_json);
          if (!existing.deployments.some((d) => d.supplierId === activeOrg.id)) {
            existing.deployments.push(item.deployment);
            merged += 1;
          }
          db.prepare('UPDATE components SET payload_json = ?, updated_at = ? WHERE id = ?').run(JSON.stringify(existing), now, item.id);
        } else {
          const { deployment, ...rest } = item;
          db.prepare('INSERT INTO components (id, payload_json, updated_at) VALUES (?, ?, ?)').run(
            item.id,
            JSON.stringify({ ...rest, deployments: [deployment] }),
            now,
          );
          added += 1;
        }
      }

      logActivity({
        id: makeId('act'),
        timestamp: now,
        actor: activeOrg.shortName,
        category: 'crypto',
        message: `Imported ${imported.length} SBOM component${imported.length === 1 ? '' : 's'} (${added} new, ${merged} linked to existing passport).`,
      });
      return json(res, 201, { importedCount: imported.length, added, merged, state: buildBootstrapState(activeOrg) });
    }

    // Real relay outage toggle
    if (pathname === '/api/relay/outage' && method === 'POST') {
      const body = await readJsonBody(req);
      setMeta('simulateOutage', Boolean(body.outage) ? 'true' : 'false');
      return json(res, 200, buildBootstrapState(activeOrg));
    }

    // Real sync queue reconciliation endpoint (returns real HTTP 503 if outage active!)
    if (pathname === '/api/sync' && method === 'POST') {
      const body = await readJsonBody(req);
      const targetIds = Array.isArray(body.queueIds) ? body.queueIds.map((x) => sanitizeText(x, 60)).filter(Boolean) : null;
      const outage = getMeta('simulateOutage', 'false') === 'true';
      const rows = db.prepare('SELECT * FROM sync_queue').all();
      const targets = targetIds ? rows.filter((r) => targetIds.includes(r.id)) : rows;
      const now = new Date().toISOString();

      if (targets.length === 0) {
        return json(res, 200, { reconciled: 0, state: buildBootstrapState(activeOrg) });
      }

      if (outage) {
        for (const r of targets) {
          const q = JSON.parse(r.payload_json);
          q.status = 'failed';
          q.retries = (q.retries ?? 0) + 1;
          q.lastAttemptAt = now;
          q.errorMessage = 'Relay HTTP 503 — coordination hub unreachable (server outage simulated).';
          db.prepare('UPDATE sync_queue SET payload_json = ? WHERE id = ?').run(JSON.stringify(q), r.id);
          if (q.incidentId) {
            const incRow = db.prepare('SELECT payload_json FROM incidents WHERE id = ?').get(q.incidentId);
            if (incRow) {
              const inc = JSON.parse(incRow.payload_json);
              inc.syncState = 'failed';
              inc.timeline.push({ id: makeId('tl'), timestamp: now, actor: 'Mesh Sync Relay', actorOrgId: 'cc-01', kind: 'sync', message: 'Server returned HTTP 503 during sync attempt. Retained for retry.', syncState: 'failed' });
              db.prepare('UPDATE incidents SET sync_state = ?, payload_json = ?, updated_at = ? WHERE id = ?').run('failed', JSON.stringify(inc), now, q.incidentId);
            }
          }
        }
        logActivity({ id: makeId('act'), timestamp: now, actor: 'Mesh Sync Relay', category: 'sync', message: `HTTP 503 outage blocked sync for ${targets.length} item${targets.length === 1 ? '' : 's'}.` });
        return json(res, 503, { error: 'Relay HTTP 503 — simulated coordination hub outage.', state: buildBootstrapState(activeOrg) });
      }

      for (const r of targets) {
        const q = JSON.parse(r.payload_json);
        db.prepare('DELETE FROM sync_queue WHERE id = ?').run(r.id);
        if (q.incidentId) {
          const incRow = db.prepare('SELECT payload_json FROM incidents WHERE id = ?').get(q.incidentId);
          if (incRow) {
            const inc = JSON.parse(incRow.payload_json);
            inc.syncState = 'synced';
            inc.timeline = inc.timeline.map((t) => (t.syncState !== 'synced' ? { ...t, syncState: 'synced' } : t));
            inc.timeline.push({ id: makeId('tl'), timestamp: now, actor: 'Mesh Sync Relay', actorOrgId: 'cc-01', kind: 'sync', message: 'Reconciled offline capsule update with coordination SQLite store.', syncState: 'synced' });
            db.prepare('UPDATE incidents SET sync_state = ?, payload_json = ?, updated_at = ? WHERE id = ?').run('synced', JSON.stringify(inc), now, q.incidentId);
          }
        }
      }
      setMeta('lastSyncedAt', now);
      logActivity({ id: makeId('act'), timestamp: now, actor: activeOrg.shortName, category: 'sync', message: `Synchronised ${targets.length} queued operation${targets.length === 1 ? '' : 's'} with backend hub.` });
      return json(res, 200, { reconciled: targets.length, state: buildBootstrapState(activeOrg) });
    }

    // Remove item from outbox
    const delQueue = pathname.match(/^\/api\/sync\/([^/]+)$/);
    if (delQueue && method === 'DELETE') {
      const queueId = decodeURIComponent(delQueue[1]);
      const row = db.prepare('SELECT * FROM sync_queue WHERE id = ?').get(queueId);
      if (!row) return json(res, 404, { error: 'Outbox item not found.' });
      db.prepare('DELETE FROM sync_queue WHERE id = ?').run(queueId);
      const q = JSON.parse(row.payload_json);
      if (q.incidentId) {
        const incRow = db.prepare('SELECT payload_json FROM incidents WHERE id = ?').get(q.incidentId);
        if (incRow) {
          const inc = JSON.parse(incRow.payload_json);
          inc.syncState = 'synced';
          db.prepare('UPDATE incidents SET sync_state = ?, payload_json = ? WHERE id = ?').run('synced', JSON.stringify(inc), q.incidentId);
        }
      }
      return json(res, 200, buildBootstrapState(activeOrg));
    }

    // Reset seeded demo data (Coordination Centre only)
    if (pathname === '/api/demo/reset' && method === 'POST') {
      if (activeOrg.role !== 'coordination_centre') {
        return json(res, 403, { error: 'Only the Coordination Centre can reset the seeded demo database.' });
      }
      seedDatabase();
      // Keep the caller's session alive so the UI stays signed in smoothly
      const rawToken = generateOpaqueToken();
      const tokenHash = sha256Hex(rawToken);
      const now = new Date();
      db.prepare('INSERT INTO sessions (token_hash, org_id, created_at, expires_at) VALUES (?, ?, ?, ?)').run(
        tokenHash,
        activeOrg.id,
        now.toISOString(),
        new Date(now.getTime() + SESSION_TTL_MS).toISOString(),
      );
      const cookie = `${SESSION_COOKIE}=${encodeURIComponent(rawToken)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}${reqIsHttps ? '; Secure' : ''}`;
      return json(res, 200, buildBootstrapState(activeOrg), { 'Set-Cookie': cookie }, reqIsHttps);
    }

    return json(res, 404, { error: `Unknown API route: ${method} ${pathname}` });
  }

  const server = http.createServer(async (req, res) => {
    try {
      const parsed = new URL(req.url || '/', 'http://127.0.0.1');
      if (parsed.pathname.startsWith('/api/')) {
        await handleApi(req, res, parsed.pathname, req.method || 'GET');
        return;
      }
      serveStatic(req, res, parsed.pathname);
    } catch (err) {
      const status = typeof err?.status === 'number' ? err.status : 500;
      json(res, status, { error: status >= 500 ? 'Internal server error.' : err.message });
    }
  });

  return { server, ctx, DEMO_PASSWORDS };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const host = process.env.HOST || (process.env.PORT ? '0.0.0.0' : '127.0.0.1');
  const port = Number(process.env.PORT || 4173);
  const { server } = createRakshaMeshServer();
  server.listen(port, host, () => {
    console.log(`RakshaMesh hardened server listening at http://${host}:${port}`);
    console.log('Security: Strict CSP (no unsafe-inline) | AES-256-GCM enclave vault | ECDH-P256 envelopes | SQLite RBAC');
  });
  const shutdown = () => {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 5000).unref();
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}
