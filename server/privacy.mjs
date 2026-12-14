/**
 * Shared server-side hybrid privacy engine:
 *  1. Strict allowlist extraction (unknown keys dropped)
 *  2. Deterministic regex + exact-secret scrubbing
 *  3. Heuristic prose scanner (possible codenames, personal names, high-entropy secrets, custom blocklist)
 *  4. Mandatory human privacy-review gate enforcement
 */

function escapeRegExp(literal) {
  return literal.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const CODENAME_EXCLUSIONS = new Set([
  'SHA-256',
  'ECDSA',
  'P-256',
  'TLP',
  'AMBER',
  'GREEN',
  'CLEAR',
  'UTC',
  'HTTP',
  'SBOM',
  'RTOS',
  'HSM',
  'CAN',
  'SDK',
  'LTS',
  'VLAN',
  'CRL',
  'NDCCC',
  'ASTRARTOS',
  'NAVLINK',
  'CRYPTOVAULT',
  'RADARBUS',
  'SKYGUARD',
  'FLIGHTMUX',
  'HULLWATCH',
  'REDACTED',
  'IP',
  'EMAIL',
  'OPERATOR',
  'FACILITY',
  'HOST',
  'TOKEN',
  'SECRET',
  'PHONE',
  'PATH',
  'ASSET',
  'BLOCKED',
]);

export function redactFreeText(text, extraSecrets = [], customBlocklist = []) {
  let replacements = 0;
  let sanitized = String(text ?? '');
  const matched = new Set();

  for (const word of customBlocklist) {
    const val = String(word).trim();
    if (val.length < 3) continue;
    const regex = new RegExp(`\\b${escapeRegExp(val)}\\b`, 'gi');
    sanitized = sanitized.replace(regex, () => {
      replacements += 1;
      matched.add('[REDACTED-BLOCKED]');
      return '[REDACTED-BLOCKED]';
    });
  }

  for (const item of extraSecrets) {
    const val = String(item?.value ?? '').trim();
    if (val.length < 3) continue;
    const regex = new RegExp(escapeRegExp(val), 'gi');
    sanitized = sanitized.replace(regex, () => {
      replacements += 1;
      matched.add(item.token);
      return item.token;
    });
  }

  const patterns = [
    { regex: /\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi, token: '[REDACTED-TOKEN]' },
    { regex: /\b(?:token|api[_-]?key|secret|password)\s*[:=]\s*[^\s,;]+/gi, token: '[REDACTED-SECRET]' },
    { regex: /\b(?:25[0-5]|2[0-4]\d|1?\d?\d)(?:\.(?:25[0-5]|2[0-4]\d|1?\d?\d)){3}\b/g, token: '[REDACTED-IP]' },
    { regex: /\b(?:[0-9a-f]{1,4}:){7}[0-9a-f]{1,4}\b/gi, token: '[REDACTED-IP]' },
    { regex: /\b(?:[0-9a-f]{1,4}:)+:(?:[0-9a-f]{1,4}:)*[0-9a-f]{1,4}\b|\b(?:[0-9a-f]{1,4}:){1,6}:\b/gi, token: '[REDACTED-IP]' },
    { regex: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, token: '[REDACTED-EMAIL]' },
    { regex: /\b(?:[A-Za-z0-9-]+\.)+(?:internal|local|lan|corp|intranet)\b/gi, token: '[REDACTED-HOST]' },
    { regex: /\b(?:BADGE|EMP|STAFF|ID)-[A-Z0-9-]+\b/gi, token: '[REDACTED-OPERATOR]' },
    { regex: /\b(?:BAY|HANGAR|RACK|LAB|BUNKER|SITE)-[A-Z0-9-]+\b/gi, token: '[REDACTED-FACILITY]' },
    { regex: /\b(?:[A-Za-z]:\\Users\\[^\s,;]+|\/(?:home|Users)\/[^\s,;]+)/g, token: '[REDACTED-PATH]' },
    { regex: /\+\d{1,3}[-\s]?\d{6,12}\b|\b(?:\(\d{2,4}\)[-\s]?)?\d{3,5}[-\s]\d{4,6}\b/g, token: '[REDACTED-PHONE]' },
  ];

  for (const { regex, token } of patterns) {
    sanitized = sanitized.replace(regex, () => {
      replacements += 1;
      matched.add(token);
      return token;
    });
  }

  return { sanitized, replacements, matchedTypes: Array.from(matched) };
}

function shannonEntropy(str) {
  const counts = new Map();
  for (const ch of str) counts.set(ch, (counts.get(ch) ?? 0) + 1);
  let h = 0;
  for (const c of counts.values()) {
    const p = c / str.length;
    h -= p * Math.log2(p);
  }
  return h;
}

/**
 * Heuristic scanner for prose secrets that regexes cannot reliably delete safely
 * on their own (codenames, personal names, high-entropy strings, 6+ digit IDs).
 */
export function scanProseSensitivity(text) {
  const cleaned = String(text ?? '').replace(/\[REDACTED-[A-Z0-9-]+\]/g, ' ');
  const findings = [];
  const seen = new Set();

  const push = (kind, sample, message) => {
    const key = `${kind}:${sample.toLowerCase()}`;
    if (seen.has(key)) return;
    seen.add(key);
    findings.push({ kind, sample, message });
  };

  // Potential project/operation codenames
  const codenameRe = /\b(?:Project|Operation|Codename|Exercise)\s+([A-Z][A-Za-z0-9-]{2,})/g;
  let m;
  while ((m = codenameRe.exec(cleaned)) !== null) {
    push('codename', m[0], 'Possible programme or operation codename detected.');
  }

  // Potential personal names after honorifics or attribution verbs
  const nameRe = /\b(?:Mr\.|Ms\.|Mrs\.|Dr\.|Capt\.|Maj\.|Col\.|reported by|contact|owner)\s+([A-Z][a-z]{2,}\s+[A-Z][a-z]{2,})\b/g;
  while ((m = nameRe.exec(cleaned)) !== null) {
    push('person_name', m[1], 'Possible personal name detected — confirm anonymisation.');
  }

  // Unlisted ALL-CAPS acronyms/codewords >= 5 chars
  const capsRe = /\b[A-Z]{5,}(?:-[A-Z0-9]+)?\b/g;
  while ((m = capsRe.exec(cleaned)) !== null) {
    const token = m[0];
    if (CODENAME_EXCLUSIONS.has(token) || CODENAME_EXCLUSIONS.has(token.split('-')[0])) continue;
    if (token.startsWith('SBOM-') || token.startsWith('INC-') || token.startsWith('KEY-')) continue;
    push('codeword', token, 'Unlisted uppercase identifier — verify it is not a secret tag or codename.');
  }

  // Standalone 6+ digit identifiers (serial numbers, phone fragments, badge numbers)
  const idRe = /\b\d{6,14}\b/g;
  while ((m = idRe.exec(cleaned)) !== null) {
    push('numeric_id', m[0], 'Long numeric identifier detected (possible serial/account/badge number).');
  }

  // High-entropy tokens >= 24 chars (possible API key/secret not labeled with token=/Bearer)
  const entropyRe = /\b[A-Za-z0-9+/=_-]{24,}\b/g;
  while ((m = entropyRe.exec(cleaned)) !== null) {
    const candidate = m[0];
    if (/^[0-9a-f]{64}$/i.test(candidate)) continue; // Allowed full SHA-256 hash
    if (shannonEntropy(candidate) >= 3.8) {
      push('high_entropy', `${candidate.slice(0, 10)}…`, 'High-entropy string detected — confirm it is not a credential.');
    }
  }

  return findings;
}

const ALLOWED_SEVERITIES = new Set(['low', 'moderate', 'high', 'critical']);
const ALLOWED_INDICATOR_TYPES = new Set([
  'checksum_drift',
  'signature_mismatch',
  'telemetry_anomaly',
  'config_deviation',
  'policy_violation',
]);

/**
 * Allowlist normalizer for incoming incident drafts — drops arbitrary unknown keys
 * to prevent mass-assignment and unredacted field pass-through.
 */
export function allowlistIncidentDraft(raw) {
  const safeStr = (v, max) =>
    typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim().slice(0, max) : '';

  const blocklist = Array.isArray(raw?.customBlocklist)
    ? raw.customBlocklist.map((w) => safeStr(w, 60)).filter((w) => w.length >= 3).slice(0, 20)
    : [];

  return {
    componentId: safeStr(raw?.componentId, 40),
    title: safeStr(raw?.title, 180),
    eventType: safeStr(raw?.eventType, 80) || 'Integrity Mismatch',
    severity: ALLOWED_SEVERITIES.has(raw?.severity) ? raw.severity : 'moderate',
    summary: safeStr(raw?.summary, 1200),
    affectedAssetInternal: safeStr(raw?.affectedAssetInternal, 120) || 'INTERNAL-ASSET-01',
    affectedAssetAlias: safeStr(raw?.affectedAssetAlias, 120) || 'Protected Subsystem Class [REDACTED]',
    internalHostIp: safeStr(raw?.internalHostIp, 64) || '10.0.0.12',
    operatorBadge: safeStr(raw?.operatorBadge, 80) || 'BADGE-ANON-01',
    facilityBay: safeStr(raw?.facilityBay, 80) || 'LAB-SECTOR-1',
    indicatorType: ALLOWED_INDICATOR_TYPES.has(raw?.indicatorType) ? raw.indicatorType : 'checksum_drift',
    indicatorValue: safeStr(raw?.indicatorValue, 200),
    indicatorNote: safeStr(raw?.indicatorNote, 300),
    customBlocklist: blocklist,
    privacyReviewConfirmed: Boolean(raw?.privacyReviewConfirmed),
    telemetry: raw?.telemetry && typeof raw.telemetry === 'object' ? {
      pollIntervalSec: Number.isFinite(Number(raw.telemetry.pollIntervalSec)) ? Math.max(1, Math.min(3600, Number(raw.telemetry.pollIntervalSec))) : 300,
      checksumMismatchCount: Number.isFinite(Number(raw.telemetry.checksumMismatchCount)) ? Math.max(0, Math.min(100, Number(raw.telemetry.checksumMismatchCount))) : 0,
      failedVerifyCount: Number.isFinite(Number(raw.telemetry.failedVerifyCount)) ? Math.max(0, Math.min(100, Number(raw.telemetry.failedVerifyCount))) : 0,
      crlAgeDays: Number.isFinite(Number(raw.telemetry.crlAgeDays)) ? Math.max(0, Math.min(365, Number(raw.telemetry.crlAgeDays))) : 5,
      configDriftScore: Number.isFinite(Number(raw.telemetry.configDriftScore)) ? Math.max(0, Math.min(100, Number(raw.telemetry.configDriftScore))) : 0,
    } : undefined,
  };
}
