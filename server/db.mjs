import path from 'node:path';
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import {
  decryptAtRest,
  deriveSubkey,
  encryptAtRest,
  generateOrgKeypairs,
  hashPassword,
  loadOrCreateMasterKey,
  sealRecipientEnvelope,
  sha256Hex,
  signPayloadEcdsa,
} from './security.mjs';
import { inferTelemetryFromDraft, scoreTelemetryAnomaly } from './anomaly.mjs';

export const DEMO_PASSWORDS = {
  'cc-01': 'raksha-demo-cc',
  'sup-a': 'raksha-demo-a',
  'sup-b': 'raksha-demo-b',
  'sup-c': 'raksha-demo-c',
};

export const SEED_ORGS = [
  {
    id: 'cc-01',
    code: 'NDCCC',
    name: 'National Defence Cyber Coord Centre',
    shortName: 'Coord Centre',
    role: 'coordination_centre',
    sector: 'Joint Supply-Chain Assurance',
    tier: 'National Hub',
    location: 'Command Zone Alpha (Demo)',
    keyId: 'KEY-NDCCC-VERIFY-01',
    nodeStatus: 'nominal',
    accent: '#38bdf8',
  },
  {
    id: 'sup-a',
    code: 'SUP-A',
    name: 'Kaveri Aero Systems',
    shortName: 'Supplier A',
    role: 'supplier',
    sector: 'Avionics & Flight Control',
    tier: 'Tier-1 Prime',
    location: 'Sector South-1 (Demo)',
    keyId: 'KEY-KAV-P256-2026-A1',
    nodeStatus: 'advisory',
    accent: '#14b8a6',
  },
  {
    id: 'sup-b',
    code: 'SUP-B',
    name: 'BharatPulse Electronics',
    shortName: 'Supplier B',
    role: 'supplier',
    sector: 'Tactical Radar & Sensors',
    tier: 'Tier-1 Subsystem',
    location: 'Sector West-2 (Demo)',
    keyId: 'KEY-BPE-P256-2026-B4',
    nodeStatus: 'advisory',
    accent: '#f59e0b',
  },
  {
    id: 'sup-c',
    code: 'SUP-C',
    name: 'Sahyadri Defence Works',
    shortName: 'Supplier C',
    role: 'supplier',
    sector: 'Armoured Mobility & Comms',
    tier: 'Tier-1 Integrator',
    location: 'Sector Central-4 (Demo)',
    keyId: 'KEY-SDW-P256-2026-C2',
    nodeStatus: 'nominal',
    accent: '#a78bfa',
  },
];

export const SEED_COMPONENTS = [
  {
    id: 'cmp-rtos',
    name: 'AstraRTOS Bootloader',
    version: 'v4.2.1',
    kind: 'firmware',
    category: 'Real-Time OS / Boot Firmware',
    originSupplier: 'Kaveri Aero Systems',
    maintainerOrgId: 'sup-a',
    sbomFormat: 'CycloneDX 1.5',
    sbomId: 'SBOM-ASTRA-421-09F',
    sha256: '4a9f2d8e71c30b5a92f6e1c8d4a7b2e09c5f8a3d1e6b4c7a90f2d5e8b1c4a6f3',
    buildSignatureStatus: 'verified',
    baseRiskScore: 34,
    patchAvailable: true,
    recommendedVersion: 'v4.2.2-lts',
    description:
      'Signed real-time boot image shared across avionics controllers, radar processing nodes, and armoured vehicle telemetry gateways.',
    deployments: [
      { supplierId: 'sup-a', environment: 'Avionics Bench & Pre-Flight Lab', versionDeployed: 'v4.2.1', unitCount: 42, lastVerifiedAt: '2026-12-14T06:40:00.000Z' },
      { supplierId: 'sup-b', environment: 'Radar Signal Controller Rack', versionDeployed: 'v4.2.1', unitCount: 28, lastVerifiedAt: '2026-12-14T05:55:00.000Z' },
      { supplierId: 'sup-c', environment: 'Armoured Gateway Testbed', versionDeployed: 'v4.2.1', unitCount: 19, lastVerifiedAt: '2026-12-14T05:10:00.000Z' },
    ],
  },
  {
    id: 'cmp-nav',
    name: 'NavLink Telemetry SDK',
    version: 'v2.8.0',
    kind: 'software',
    category: 'Telemetry & Sync Library',
    originSupplier: 'BharatPulse Electronics',
    maintainerOrgId: 'sup-b',
    sbomFormat: 'CycloneDX 1.5',
    sbomId: 'SBOM-NAVLINK-280-31C',
    sha256: '8c1d7f4b2a9e50c3d8f1a6b4e9c2d7f0a5b8c3e1d6f4a9b2c7e0d5f8a1b4c9e2',
    buildSignatureStatus: 'review',
    baseRiskScore: 32,
    patchAvailable: true,
    recommendedVersion: 'v2.8.3',
    description:
      'Lightweight telemetry transport library used for health heartbeats and configuration digest reporting across partner maintenance depots.',
    deployments: [
      { supplierId: 'sup-a', environment: 'Ground Maintenance Terminal', versionDeployed: 'v2.8.0', unitCount: 16, lastVerifiedAt: '2026-12-14T06:15:00.000Z' },
      { supplierId: 'sup-b', environment: 'Depot Sync Service', versionDeployed: 'v2.8.0', unitCount: 24, lastVerifiedAt: '2026-12-14T07:05:00.000Z' },
      { supplierId: 'sup-c', environment: 'Field Fleet Diagnostics', versionDeployed: 'v2.8.0', unitCount: 31, lastVerifiedAt: '2026-12-14T06:50:00.000Z' },
    ],
  },
  {
    id: 'cmp-hsm',
    name: 'CryptoVault HSM Firmware',
    version: 'v3.1.4',
    kind: 'firmware',
    category: 'Hardware Security Module',
    originSupplier: 'BharatPulse Electronics',
    maintainerOrgId: 'sup-b',
    sbomFormat: 'SPDX 2.3',
    sbomId: 'SBOM-CVAULT-314-77D',
    sha256: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    buildSignatureStatus: 'review',
    baseRiskScore: 22,
    patchAvailable: true,
    recommendedVersion: 'v3.1.6',
    description:
      'Key-custody firmware backing local ECDSA capsule signing and offline attestation storage.',
    deployments: [
      { supplierId: 'sup-a', environment: 'Signing Enclave', versionDeployed: 'v3.1.4', unitCount: 8, lastVerifiedAt: '2026-12-14T04:30:00.000Z' },
      { supplierId: 'sup-b', environment: 'Key Vault Cluster', versionDeployed: 'v3.1.4', unitCount: 12, lastVerifiedAt: '2026-12-14T04:45:00.000Z' },
    ],
  },
  {
    id: 'cmp-can',
    name: 'RadarBus CAN Driver',
    version: 'v1.9.2',
    kind: 'firmware',
    category: 'Fieldbus Driver',
    originSupplier: 'Sahyadri Defence Works',
    maintainerOrgId: 'sup-c',
    sbomFormat: 'CycloneDX 1.5',
    sbomId: 'SBOM-RBUS-192-54A',
    sha256: '5f4dcc3b5aa765d61d8327deb882cf99d1e3b7a94c2f6e8a0b5d3c7f1e9a4b2c',
    buildSignatureStatus: 'verified',
    baseRiskScore: 18,
    patchAvailable: true,
    recommendedVersion: 'v1.9.4',
    description:
      'Deterministic CAN bus messaging driver bridging sensor turrets and diagnostics consoles.',
    deployments: [
      { supplierId: 'sup-b', environment: 'Mobile Radar Bus', versionDeployed: 'v1.9.2', unitCount: 15, lastVerifiedAt: '2026-12-13T21:10:00.000Z' },
      { supplierId: 'sup-c', environment: 'Chassis Telemetry Bus', versionDeployed: 'v1.9.2', unitCount: 36, lastVerifiedAt: '2026-12-13T22:00:00.000Z' },
    ],
  },
  {
    id: 'cmp-guard',
    name: 'SkyGuard BootVerify Agent',
    version: 'v1.4.0',
    kind: 'software',
    category: 'Attestation & Integrity Agent',
    originSupplier: 'Kaveri Aero Systems',
    maintainerOrgId: 'sup-a',
    sbomFormat: 'SPDX 2.3',
    sbomId: 'SBOM-SGUARD-140-62B',
    sha256: '71a8d2e4c9f0b3a6d1e5f8c2a4b7d9e0c3f6a1b5d8e2c4f7a9b0d3e6c1f4a8b2',
    buildSignatureStatus: 'verified',
    baseRiskScore: 20,
    patchAvailable: false,
    description:
      'Offline image attestation daemon comparing staged firmware digests against signed golden manifests.',
    deployments: [
      { supplierId: 'sup-a', environment: 'Release Gate Server', versionDeployed: 'v1.4.0', unitCount: 6, lastVerifiedAt: '2026-12-14T06:05:00.000Z' },
      { supplierId: 'sup-c', environment: 'Integration Lab Gateway', versionDeployed: 'v1.4.0', unitCount: 9, lastVerifiedAt: '2026-12-14T05:45:00.000Z' },
    ],
  },
  {
    id: 'cmp-mux',
    name: 'FlightMux Sensor Suite',
    version: 'v5.0.2',
    kind: 'software',
    category: 'Sensor Aggregation Service',
    originSupplier: 'Kaveri Aero Systems',
    maintainerOrgId: 'sup-a',
    sbomFormat: 'SPDX 2.3',
    sbomId: 'SBOM-FMUX-502-12E',
    sha256: '2c26b46b68ffc68ff99b453c1d30413413422d706483bfa0f98a5e886266e7ae',
    buildSignatureStatus: 'verified',
    baseRiskScore: 16,
    patchAvailable: false,
    description:
      'Single-supplier inertial sensor aggregation software used inside Kaveri Aero calibration bays.',
    deployments: [
      { supplierId: 'sup-a', environment: 'Calibration Stand', versionDeployed: 'v5.0.2', unitCount: 11, lastVerifiedAt: '2026-12-14T03:00:00.000Z' },
    ],
  },
  {
    id: 'cmp-hull',
    name: 'HullWatch Diagnostics',
    version: 'v2.3.7',
    kind: 'software',
    category: 'Predictive Maintenance UI',
    originSupplier: 'Sahyadri Defence Works',
    maintainerOrgId: 'sup-c',
    sbomFormat: 'CycloneDX 1.5',
    sbomId: 'SBOM-HULL-237-88B',
    sha256: '9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08',
    buildSignatureStatus: 'verified',
    baseRiskScore: 12,
    patchAvailable: false,
    description:
      'Standalone maintenance health console operating inside air-gapped Sahyadri depot workstations.',
    deployments: [
      { supplierId: 'sup-c', environment: 'Depot Diagnostic Console', versionDeployed: 'v2.3.7', unitCount: 22, lastVerifiedAt: '2026-12-14T02:20:00.000Z' },
    ],
  },
];

export function createPlaybook(preCompleted = [], ts = new Date().toISOString()) {
  const base = [
    { id: 'ev-1', stage: 'evidence', title: 'Capture read-only integrity baseline', description: 'Record firmware/software SHA-256 digest and configuration snapshot from the affected subsystem before making changes.', ownerRole: 'Local Asset Custodian', slaMinutes: 15, required: true },
    { id: 'ev-2', stage: 'evidence', title: 'Verify capsule signature & redaction manifest', description: 'Confirm payload digest integrity and verify internal hostnames, IPs, and operator IDs remain stripped.', ownerRole: 'Privacy Gate Officer', slaMinutes: 20, required: true },
    { id: 'iso-1', stage: 'isolate', title: 'Segment affected component from operational bus', description: 'Move impacted node to air-gapped diagnostic VLAN and disable automated update pulls until checksums match.', ownerRole: 'OT Network Defender', slaMinutes: 30, required: true },
    { id: 'iso-2', stage: 'isolate', title: 'Confirm fallback safe-state configuration', description: 'Switch dependant systems to verified last-known-good baseline image and monitor for repeated drift.', ownerRole: 'Systems Engineer', slaMinutes: 45, required: true },
    { id: 'not-1', stage: 'notify', title: 'Dispatch redacted advisories to shared-component partners', description: 'Issue privacy-preserving warnings to every supplier deploying the matching SBOM component version.', ownerRole: 'Mesh Coordinator', slaMinutes: 30, required: true },
    { id: 'not-2', stage: 'notify', title: 'Track partner receipt & local verification checks', description: 'Collect supplier acknowledgements confirming they initiated read-only digest verification.', ownerRole: 'Coordination Centre Duty Lead', slaMinutes: 90, required: true },
    { id: 'rep-1', stage: 'report', title: 'Validate zero sensitive leakage in structured summary', description: 'Review the redacted export preview to ensure TLP:AMBER disclosure rules are satisfied.', ownerRole: 'Compliance Reviewer', slaMinutes: 120, required: true },
    { id: 'rep-2', stage: 'report', title: 'Export signed incident summary bundle', description: 'Download JSON/Markdown summary or print executive briefing for coordination centre archive.', ownerRole: 'Coordination Centre Duty Lead', slaMinutes: 120, required: true },
  ];
  return base.map((step) => {
    const completed = preCompleted.includes(step.id);
    return {
      ...step,
      completed,
      completedAt: completed ? ts : undefined,
      completedBy: completed ? 'Automated Capsule Pipeline' : undefined,
      note: '',
    };
  });
}

export function canonicalCapsulePayload(capsule) {
  return JSON.stringify({
    id: capsule.id,
    title: capsule.title,
    componentId: capsule.componentId,
    severity: capsule.severity,
    tlp: capsule.tlp,
    affectedAssetAlias: capsule.affectedAssetAlias,
    reporterAlias: capsule.reporterAlias,
    detectedAt: capsule.detectedAt,
    summary: capsule.summary,
    redactionManifestHash: capsule.redactionStatus.manifestHash,
    indicatorValues: [...capsule.indicators.map((i) => i.value)].sort(),
  });
}

export function openDatabase(dataDir = path.resolve(process.cwd(), 'data')) {
  fs.mkdirSync(dataDir, { recursive: true });
  const dbPath = path.join(dataDir, 'rakshamesh.db');
  const masterKey = loadOrCreateMasterKey(dataDir);
  const vaultKey = deriveSubkey(masterKey, 'enclave-vault');
  const keyCustodyKey = deriveSubkey(masterKey, 'org-private-keys');

  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS orgs (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL,
      name TEXT NOT NULL,
      short_name TEXT NOT NULL,
      role TEXT NOT NULL,
      sector TEXT NOT NULL,
      tier TEXT NOT NULL,
      location TEXT NOT NULL,
      key_id TEXT NOT NULL,
      node_status TEXT NOT NULL,
      accent TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS users (
      org_id TEXT PRIMARY KEY,
      username TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      display_name TEXT NOT NULL,
      FOREIGN KEY (org_id) REFERENCES orgs(id)
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      org_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      FOREIGN KEY (org_id) REFERENCES orgs(id)
    );

    CREATE TABLE IF NOT EXISTS org_keys (
      org_id TEXT PRIMARY KEY,
      key_id TEXT NOT NULL,
      ecdh_public_pem TEXT NOT NULL,
      ecdsa_public_pem TEXT NOT NULL,
      ecdsa_public_jwk TEXT NOT NULL,
      encrypted_private_keys TEXT NOT NULL,
      FOREIGN KEY (org_id) REFERENCES orgs(id)
    );

    CREATE TABLE IF NOT EXISTS components (
      id TEXT PRIMARY KEY,
      payload_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS incidents (
      id TEXT PRIMARY KEY,
      origin_org_id TEXT NOT NULL,
      component_id TEXT NOT NULL,
      sync_state TEXT NOT NULL,
      status TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS enclave_vault (
      incident_id TEXT PRIMARY KEY,
      origin_org_id TEXT NOT NULL,
      ciphertext TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (incident_id) REFERENCES incidents(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS capsule_envelopes (
      incident_id TEXT NOT NULL,
      recipient_org_id TEXT NOT NULL,
      envelope_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY (incident_id, recipient_org_id),
      FOREIGN KEY (incident_id) REFERENCES incidents(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS sync_queue (
      id TEXT PRIMARY KEY,
      origin_org_id TEXT NOT NULL,
      incident_id TEXT,
      payload_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS activity (
      id TEXT PRIMARY KEY,
      timestamp TEXT NOT NULL,
      payload_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS server_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `);

  function getOrgKeys(orgId) {
    const row = db.prepare('SELECT * FROM org_keys WHERE org_id = ?').get(orgId);
    if (!row) return null;
    const priv = decryptAtRest(row.encrypted_private_keys, keyCustodyKey);
    return {
      orgId: row.org_id,
      keyId: row.key_id,
      ecdhPublicPem: row.ecdh_public_pem,
      ecdsaPublicPem: row.ecdsa_public_pem,
      ecdsaPublicJwk: JSON.parse(row.ecdsa_public_jwk),
      ecdhPrivatePem: priv.ecdhPrivatePem,
      ecdsaPrivatePem: priv.ecdsaPrivatePem,
    };
  }

  function sealEnvelopesForIncident(capsule) {
    const recipients = new Set(['cc-01', capsule.originOrgId]);
    for (const w of capsule.partnerWarnings) recipients.add(w.supplierId);
    const ins = db.prepare(`
      INSERT OR REPLACE INTO capsule_envelopes (incident_id, recipient_org_id, envelope_json, created_at)
      VALUES (?, ?, ?, ?)
    `);
    for (const rid of recipients) {
      const rKeys = getOrgKeys(rid);
      if (!rKeys) continue;
      const env = sealRecipientEnvelope(
        {
          capsuleId: capsule.id,
          title: capsule.title,
          componentId: capsule.componentId,
          severity: capsule.severity,
          summary: capsule.summary,
          affectedAssetAlias: capsule.affectedAssetAlias,
          indicators: capsule.indicators,
          anomalyScore: capsule.anomalyAnalysis?.score ?? null,
        },
        rKeys.ecdhPublicPem,
        rid,
      );
      ins.run(capsule.id, rid, JSON.stringify(env), capsule.detectedAt);
    }
  }

  function insertSeedIncident(def) {
    const originOrg = SEED_ORGS.find((o) => o.id === def.originOrgId);
    const originKeys = getOrgKeys(def.originOrgId);
    const manifestHash = sha256Hex(
      JSON.stringify(def.redactedFields.map((f) => ({ field: f.field, reason: f.reason, out: f.redactedValue }))),
    );
    const anomalyAnalysis = scoreTelemetryAnomaly(inferTelemetryFromDraft(def.anomalyDraft));

    const publicCapsule = {
      id: def.id,
      capsuleHash: sha256Hex(`${def.id}:${manifestHash}:${def.detectedAt}`),
      title: def.title,
      summary: def.summary,
      eventType: def.eventType,
      severity: def.severity,
      status: def.status,
      tlp: def.tlp,
      componentId: def.componentId,
      originOrgId: def.originOrgId,
      reporterAlias: def.reporterAlias,
      affectedAssetAlias: def.affectedAssetAlias,
      detectedAt: def.detectedAt,
      updatedAt: def.updatedAt,
      syncState: def.syncState,
      anomalyAnalysis,
      redactionStatus: {
        policyName: 'RM-PRIV-STRICT v2.2',
        redactedFieldCount: def.redactedFields.length,
        piiRemoved: true,
        topologyMasked: true,
        humanReviewed: true,
        manifestHash,
        // Notice: ONLY redacted metadata stored in shared incidents table!
        fields: def.redactedFields.map((f) => ({
          field: f.field,
          label: f.label,
          reason: f.reason,
          redactedValue: f.redactedValue,
        })),
      },
      indicators: def.indicators,
      partnerWarnings: def.partnerWarnings,
      timeline: def.timeline,
      playbook: def.playbook,
    };

    const canonical = canonicalCapsulePayload(publicCapsule);
    const payloadDigest = sha256Hex(canonical);
    const sigVal = signPayloadEcdsa(canonical, originKeys.ecdsaPrivatePem);
    publicCapsule.signature = {
      algorithm: 'ECDSA P-256 / SHA-256',
      keyId: originKeys.keyId,
      signerOrgId: def.originOrgId,
      signerDisplayName: `${originOrg.name} (Signing Enclave)`,
      signedAt: def.signedAt,
      payloadDigest,
      signatureValue: sigVal,
      publicKeyJwk: originKeys.ecdsaPublicJwk,
      mode: 'webcrypto-ecdsa-p256',
      verified: true,
    };

    db.prepare(`
      INSERT INTO incidents (id, origin_org_id, component_id, sync_state, status, payload_json, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      publicCapsule.id,
      publicCapsule.originOrgId,
      publicCapsule.componentId,
      publicCapsule.syncState,
      publicCapsule.status,
      JSON.stringify(publicCapsule),
      publicCapsule.detectedAt,
      publicCapsule.updatedAt,
    );

    // Store raw unredacted values ONLY in the AES-256-GCM encrypted enclave_vault table
    const encryptedRaw = encryptAtRest(
      {
        originOrgId: def.originOrgId,
        originOrgName: originOrg.name,
        affectedAssetInternal: def.affectedAssetInternal,
        fields: def.redactedFields.map((f) => ({
          field: f.field,
          label: f.label,
          originalValue: f.originalValue,
        })),
      },
      vaultKey,
    );
    db.prepare(`
      INSERT INTO enclave_vault (incident_id, origin_org_id, ciphertext, created_at)
      VALUES (?, ?, ?, ?)
    `).run(publicCapsule.id, def.originOrgId, encryptedRaw, publicCapsule.detectedAt);

    sealEnvelopesForIncident(publicCapsule);
  }

  function seedDatabase() {
    db.exec(`
      DELETE FROM capsule_envelopes;
      DELETE FROM enclave_vault;
      DELETE FROM incidents;
      DELETE FROM components;
      DELETE FROM sync_queue;
      DELETE FROM activity;
      DELETE FROM sessions;
      DELETE FROM org_keys;
      DELETE FROM users;
      DELETE FROM orgs;
    `);

    const insOrg = db.prepare(`
      INSERT INTO orgs (id, code, name, short_name, role, sector, tier, location, key_id, node_status, accent)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const insUser = db.prepare(`
      INSERT INTO users (org_id, username, password_hash, display_name)
      VALUES (?, ?, ?, ?)
    `);
    const insKey = db.prepare(`
      INSERT INTO org_keys (org_id, key_id, ecdh_public_pem, ecdsa_public_pem, ecdsa_public_jwk, encrypted_private_keys)
      VALUES (?, ?, ?, ?, ?, ?)
    `);

    for (const org of SEED_ORGS) {
      insOrg.run(org.id, org.code, org.name, org.shortName, org.role, org.sector, org.tier, org.location, org.keyId, org.nodeStatus, org.accent);
      insUser.run(org.id, org.code.toLowerCase(), hashPassword(DEMO_PASSWORDS[org.id]), `${org.shortName} Duty Officer`);
      const kps = generateOrgKeypairs();
      insKey.run(
        org.id,
        org.keyId,
        kps.ecdhPublicPem,
        kps.ecdsaPublicPem,
        JSON.stringify(kps.ecdsaPublicJwk),
        encryptAtRest({ ecdhPrivatePem: kps.ecdhPrivatePem, ecdsaPrivatePem: kps.ecdsaPrivatePem }, keyCustodyKey),
      );
    }

    const insCmp = db.prepare('INSERT INTO components (id, payload_json, updated_at) VALUES (?, ?, ?)');
    for (const cmp of SEED_COMPONENTS) {
      insCmp.run(cmp.id, JSON.stringify(cmp), '2026-12-14T07:05:00.000Z');
    }

    insertSeedIncident({
      id: 'INC-2026-0142',
      title: 'Anomalous telemetry heartbeat interval in NavLink SDK v2.8.0',
      summary: 'Repeated unexpected configuration-poll intervals observed on [REDACTED-ASSET-B02] during offline depot sync. No outbound payload anomaly confirmed; digest verification requested across shared deployments.',
      eventType: 'Telemetry Anomaly',
      severity: 'high',
      status: 'investigating',
      tlp: 'TLP:AMBER',
      componentId: 'cmp-nav',
      originOrgId: 'sup-b',
      reporterAlias: 'Tier-1 Supplier (Anonymised · Hash #BPE-92)',
      affectedAssetAlias: 'Depot Sync Terminal Class [REDACTED-B02]',
      affectedAssetInternal: 'BPE-W2-DEPOT-SYNC-04',
      detectedAt: '2026-12-14T06:20:00.000Z',
      signedAt: '2026-12-14T06:21:14.000Z',
      updatedAt: '2026-12-14T07:10:00.000Z',
      syncState: 'synced',
      anomalyDraft: { indicatorType: 'telemetry_anomaly', severity: 'high' },
      redactedFields: [
        { field: 'assetTag', label: 'Internal Asset Tag', reason: 'Facility hostname & asset topology masking', originalValue: 'BPE-W2-DEPOT-SYNC-04', redactedValue: 'Depot Sync Terminal Class [REDACTED-B02]' },
        { field: 'managementIp', label: 'Internal Management IP', reason: 'Private network addressing removed', originalValue: '10.44.18.27', redactedValue: '[REDACTED-IP]' },
        { field: 'operatorId', label: 'Reporting Operator ID', reason: 'Personal identifier scrubbing', originalValue: 'BADGE-BPE-4419', redactedValue: '[REDACTED-OPERATOR]' },
        { field: 'facilityLocation', label: 'Facility Location', reason: 'Physical site anonymity', originalValue: 'LAB-RADAR-WEST-3', redactedValue: '[REDACTED-FACILITY]' },
      ],
      indicators: [
        { id: 'ind-142-1', type: 'telemetry_anomaly', value: 'poll-interval-drift: 300s -> 18s (window: 42m)', confidence: 'high', note: 'Observed during scheduled depot diagnostics cycle.', redacted: false },
        { id: 'ind-142-2', type: 'config_deviation', value: 'navlink.cfg digest mismatch vs golden-2.8.0', confidence: 'medium', note: 'Configuration flag retry_backoff altered from default baseline.', redacted: false },
      ],
      partnerWarnings: [
        { supplierId: 'sup-a', componentId: 'cmp-nav', reason: 'Deploys NavLink Telemetry SDK v2.8.0 across 16 ground maintenance terminals.', issuedAt: '2026-12-14T06:22:00.000Z', status: 'pending' },
        { supplierId: 'sup-c', componentId: 'cmp-nav', reason: 'Deploys NavLink Telemetry SDK v2.8.0 across 31 fleet diagnostics units.', issuedAt: '2026-12-14T06:22:00.000Z', acknowledgedAt: '2026-12-14T07:02:00.000Z', acknowledgedBy: 'Sahyadri Duty Officer', status: 'acknowledged' },
      ],
      timeline: [
        { id: 'tl-142-1', timestamp: '2026-12-14T06:20:00.000Z', actor: 'Supplier B Local Sensor', actorOrgId: 'sup-b', kind: 'detection', message: 'Telemetry interval drift flagged on NavLink Telemetry SDK v2.8.0.', syncState: 'synced' },
        { id: 'tl-142-2', timestamp: '2026-12-14T06:21:00.000Z', actor: 'RakshaMesh Redaction Engine', actorOrgId: 'sup-b', kind: 'redaction', message: '4 sensitive fields isolated in encrypted enclave vault; policy RM-PRIV-STRICT v2.2 applied.', syncState: 'synced' },
        { id: 'tl-142-3', timestamp: '2026-12-14T06:21:14.000Z', actor: 'Signing Enclave (KEY-BPE-P256-2026-B4)', actorOrgId: 'sup-b', kind: 'signature', message: 'Capsule signed (ECDSA P-256) and sealed with per-recipient ECDH envelopes.', syncState: 'synced' },
        { id: 'tl-142-4', timestamp: '2026-12-14T06:22:00.000Z', actor: 'NDCCC Graph Correlator', actorOrgId: 'cc-01', kind: 'warning', message: 'Partner alerts issued to Supplier A and Supplier C.', syncState: 'synced' },
        { id: 'tl-142-5', timestamp: '2026-12-14T07:02:00.000Z', actor: 'Sahyadri Defence Works', actorOrgId: 'sup-c', kind: 'ack', message: 'Supplier C acknowledged warning and initiated read-only digest verification.', syncState: 'synced' },
      ],
      playbook: createPlaybook(['ev-1', 'ev-2', 'not-1'], '2026-12-14T06:35:00.000Z'),
    });

    insertSeedIncident({
      id: 'INC-2026-0141',
      title: 'Key-rotation manifest delay on CryptoVault HSM v3.1.4',
      summary: 'Air-gapped signing node [REDACTED-ASSET-A03] held pending offline attestation update during scheduled key rotation. Queued locally for mesh delivery once the scheduled uplink window opens.',
      eventType: 'Config Deviation',
      severity: 'moderate',
      status: 'contained',
      tlp: 'TLP:AMBER',
      componentId: 'cmp-hsm',
      originOrgId: 'sup-a',
      reporterAlias: 'Tier-1 Supplier (Anonymised · Hash #KAV-74)',
      affectedAssetAlias: 'Signing Enclave Module [REDACTED-A03]',
      affectedAssetInternal: 'KAV-HSM-ENCLAVE-03',
      detectedAt: '2026-12-14T05:10:00.000Z',
      signedAt: '2026-12-14T05:12:00.000Z',
      updatedAt: '2026-12-14T05:40:00.000Z',
      syncState: 'pending',
      anomalyDraft: { indicatorType: 'config_deviation', severity: 'moderate' },
      redactedFields: [
        { field: 'assetTag', label: 'Internal Asset Tag', reason: 'Facility hostname & asset topology masking', originalValue: 'KAV-HSM-ENCLAVE-03', redactedValue: 'Signing Enclave Module [REDACTED-A03]' },
        { field: 'managementIp', label: 'Internal Management IP', reason: 'Private network addressing removed', originalValue: '10.22.9.14', redactedValue: '[REDACTED-IP]' },
        { field: 'operatorId', label: 'Reporting Operator ID', reason: 'Personal identifier scrubbing', originalValue: 'BADGE-KAV-2041', redactedValue: '[REDACTED-OPERATOR]' },
        { field: 'facilityLocation', label: 'Facility Location', reason: 'Physical site anonymity', originalValue: 'RACK-ENCLAVE-S2', redactedValue: '[REDACTED-FACILITY]' },
      ],
      indicators: [
        { id: 'ind-141-1', type: 'config_deviation', value: 'hsm-attest-manifest-seq: expected 48, observed 47', confidence: 'high', note: 'Node held in safe standby pending signed manifest refresh.', redacted: false },
      ],
      partnerWarnings: [
        { supplierId: 'sup-b', componentId: 'cmp-hsm', reason: 'Shares CryptoVault HSM Firmware v3.1.4 across 12 key-vault cluster nodes.', issuedAt: '2026-12-14T05:14:00.000Z', status: 'pending' },
      ],
      timeline: [
        { id: 'tl-141-1', timestamp: '2026-12-14T05:10:00.000Z', actor: 'Supplier A Enclave Monitor', actorOrgId: 'sup-a', kind: 'detection', message: 'Attestation manifest sequence lag observed during rotation window.', syncState: 'pending' },
        { id: 'tl-141-2', timestamp: '2026-12-14T05:12:00.000Z', actor: 'Signing Enclave (KEY-KAV-P256-2026-A1)', actorOrgId: 'sup-a', kind: 'signature', message: 'Redacted capsule signed and staged for uplink sync.', syncState: 'pending' },
      ],
      playbook: createPlaybook(['ev-1', 'ev-2', 'iso-1', 'iso-2', 'not-1'], '2026-12-14T05:35:00.000Z'),
    });

    insertSeedIncident({
      id: 'INC-2026-0140',
      title: 'Calibration schema drift in FlightMux Sensor Suite v5.0.2',
      summary: 'Minor sensor calibration profile mismatch logged on single-supplier bench unit [REDACTED-ASSET-A11]. Last relay delivery attempt timed out; capsule awaits retry.',
      eventType: 'Policy / Schema Check',
      severity: 'low',
      status: 'triage',
      tlp: 'TLP:GREEN',
      componentId: 'cmp-mux',
      originOrgId: 'sup-a',
      reporterAlias: 'Tier-1 Supplier (Anonymised · Hash #KAV-74)',
      affectedAssetAlias: 'Calibration Bench Node [REDACTED-A11]',
      affectedAssetInternal: 'KAV-CAL-BENCH-11',
      detectedAt: '2026-12-13T18:05:00.000Z',
      signedAt: '2026-12-13T18:06:00.000Z',
      updatedAt: '2026-12-13T18:45:00.000Z',
      syncState: 'failed',
      anomalyDraft: { indicatorType: 'policy_violation', severity: 'low' },
      redactedFields: [
        { field: 'assetTag', label: 'Internal Asset Tag', reason: 'Facility hostname & asset topology masking', originalValue: 'KAV-CAL-BENCH-11', redactedValue: 'Calibration Bench Node [REDACTED-A11]' },
        { field: 'managementIp', label: 'Internal Management IP', reason: 'Private network addressing removed', originalValue: '10.22.14.88', redactedValue: '[REDACTED-IP]' },
        { field: 'operatorId', label: 'Reporting Operator ID', reason: 'Personal identifier scrubbing', originalValue: 'BADGE-KAV-3190', redactedValue: '[REDACTED-OPERATOR]' },
        { field: 'facilityLocation', label: 'Facility Location', reason: 'Physical site anonymity', originalValue: 'HANGAR-CAL-02', redactedValue: '[REDACTED-FACILITY]' },
      ],
      indicators: [
        { id: 'ind-140-1', type: 'policy_violation', value: 'calibration-schema: v5.0.1 vs expected v5.0.2', confidence: 'medium', note: 'Single-supplier component — no partner alerts required.', redacted: false },
      ],
      partnerWarnings: [],
      timeline: [
        { id: 'tl-140-1', timestamp: '2026-12-13T18:05:00.000Z', actor: 'Supplier A Calibration Gate', actorOrgId: 'sup-a', kind: 'detection', message: 'Schema version mismatch detected on FlightMux Sensor Suite v5.0.2.', syncState: 'pending' },
        { id: 'tl-140-2', timestamp: '2026-12-13T18:45:00.000Z', actor: 'Mesh Sync Relay', actorOrgId: 'sup-a', kind: 'sync', message: 'Delivery attempt failed (HTTP 503 relay timeout — simulated). Queued for retry.', syncState: 'failed' },
      ],
      playbook: createPlaybook(['ev-1'], '2026-12-13T18:20:00.000Z'),
    });

    insertSeedIncident({
      id: 'INC-2026-0139',
      title: 'Stale build signature cache on RadarBus CAN Driver v1.9.2',
      summary: 'Archived lab verification mismatch caused by expired offline certificate cache on [REDACTED-ASSET-C09]. Root cause traced to clock skew; resolved via signed bundle refresh.',
      eventType: 'Certificate / Verification Drift',
      severity: 'moderate',
      status: 'resolved',
      tlp: 'TLP:GREEN',
      componentId: 'cmp-can',
      originOrgId: 'sup-c',
      reporterAlias: 'Tier-1 Supplier (Anonymised · Hash #SDW-41)',
      affectedAssetAlias: 'Chassis Diagnostics Console [REDACTED-C09]',
      affectedAssetInternal: 'SDW-C4-DIAG-09',
      detectedAt: '2026-12-12T11:15:00.000Z',
      signedAt: '2026-12-12T11:16:08.000Z',
      updatedAt: '2026-12-13T14:40:00.000Z',
      syncState: 'synced',
      anomalyDraft: { indicatorType: 'policy_violation', severity: 'moderate' },
      redactedFields: [
        { field: 'assetTag', label: 'Internal Asset Tag', reason: 'Facility hostname masking', originalValue: 'SDW-C4-DIAG-09', redactedValue: 'Chassis Diagnostics Console [REDACTED-C09]' },
        { field: 'managementIp', label: 'Internal Management IP', reason: 'Private network addressing removed', originalValue: '10.61.9.112', redactedValue: '[REDACTED-IP]' },
        { field: 'operatorId', label: 'Reporting Operator ID', reason: 'Personal identifier scrubbing', originalValue: 'BADGE-SDW-2084', redactedValue: '[REDACTED-OPERATOR]' },
      ],
      indicators: [
        { id: 'ind-139-1', type: 'policy_violation', value: 'offline-crl-age: 41d (policy max: 30d)', confidence: 'high', note: 'Resolved after air-gapped trust-store refresh.', redacted: false },
      ],
      partnerWarnings: [
        { supplierId: 'sup-b', componentId: 'cmp-can', reason: 'Shares RadarBus CAN Driver v1.9.2 across 15 mobile radar bus nodes.', issuedAt: '2026-12-12T11:18:00.000Z', acknowledgedAt: '2026-12-12T12:04:00.000Z', acknowledgedBy: 'BharatPulse Verification Desk', status: 'acknowledged' },
      ],
      timeline: [
        { id: 'tl-139-1', timestamp: '2026-12-12T11:15:00.000Z', actor: 'Supplier C Verification Check', actorOrgId: 'sup-c', kind: 'detection', message: 'Stale CRL cache triggered offline build signature warning.', syncState: 'synced' },
        { id: 'tl-139-2', timestamp: '2026-12-12T11:16:08.000Z', actor: 'Signing Enclave (KEY-SDW-P256-2026-C2)', actorOrgId: 'sup-c', kind: 'signature', message: 'Redacted capsule signed and pushed to coordination mesh.', syncState: 'synced' },
        { id: 'tl-139-3', timestamp: '2026-12-13T14:40:00.000Z', actor: 'NDCCC Coordination Desk', actorOrgId: 'cc-01', kind: 'status', message: 'Incident marked RESOLVED after Supplier B & C verified trust stores.', syncState: 'synced' },
      ],
      playbook: createPlaybook(['ev-1', 'ev-2', 'iso-1', 'iso-2', 'not-1', 'not-2', 'rep-1', 'rep-2'], '2026-12-13T14:30:00.000Z'),
    });

    const insQueue = db.prepare(`
      INSERT INTO sync_queue (id, origin_org_id, incident_id, payload_json, created_at)
      VALUES (?, ?, ?, ?, ?)
    `);
    const q141 = {
      id: 'q-seed-141',
      kind: 'capsule_submit',
      incidentId: 'INC-2026-0141',
      label: 'Submit redacted capsule INC-2026-0141 (CryptoVault HSM v3.1.4)',
      originOrgId: 'sup-a',
      createdAt: '2026-12-14T05:12:00.000Z',
      payloadHash: '91e4f2b8a7c0d5e3f1a6b8c2d4e7f0a9b3c5d8e1f2a4b6c9d0e3f5a7b8c1d4e6',
      retries: 0,
      status: 'pending',
    };
    const q140 = {
      id: 'q-seed-140',
      kind: 'capsule_submit',
      incidentId: 'INC-2026-0140',
      label: 'Retry delivery of INC-2026-0140 (FlightMux Sensor Suite v5.0.2)',
      originOrgId: 'sup-a',
      createdAt: '2026-12-13T18:06:00.000Z',
      lastAttemptAt: '2026-12-13T18:45:00.000Z',
      payloadHash: '6d2e8a0f4b7c1e9d3a5f8b2c6e0d4a7f1b9c3e5d7a2f4b6c8e0d1a3f5b7c9e2d',
      retries: 2,
      status: 'failed',
      errorMessage: 'Relay HTTP 503 — coordination hub temporarily unreachable (simulated).',
    };
    insQueue.run(q141.id, q141.originOrgId, q141.incidentId, JSON.stringify(q141), q141.createdAt);
    insQueue.run(q140.id, q140.originOrgId, q140.incidentId, JSON.stringify(q140), q140.createdAt);

    const insAct = db.prepare('INSERT INTO activity (id, timestamp, payload_json) VALUES (?, ?, ?)');
    const seedAct = [
      { id: 'act-1', timestamp: '2026-12-14T07:02:00.000Z', actor: 'Supplier C (Sahyadri)', category: 'warning', message: 'Acknowledged warning for INC-2026-0142 on NavLink Telemetry SDK v2.8.0.', incidentId: 'INC-2026-0142', componentId: 'cmp-nav' },
      { id: 'act-2', timestamp: '2026-12-14T06:22:00.000Z', actor: 'NDCCC Correlator', category: 'warning', message: 'Issued 2 shared-component alerts for NavLink Telemetry SDK v2.8.0.', incidentId: 'INC-2026-0142', componentId: 'cmp-nav' },
      { id: 'act-3', timestamp: '2026-12-14T06:21:14.000Z', actor: 'Supplier B (BharatPulse)', category: 'crypto', message: 'Created, signed & ECDH-sealed INC-2026-0142 (4 fields vaulted in server enclave).', incidentId: 'INC-2026-0142' },
      { id: 'act-4', timestamp: '2026-12-14T05:12:00.000Z', actor: 'Supplier A (Kaveri)', category: 'sync', message: 'Staged INC-2026-0141 in persistent SQLite outbox (pending uplink sync).', incidentId: 'INC-2026-0141', componentId: 'cmp-hsm' },
      { id: 'act-5', timestamp: '2026-12-13T18:45:00.000Z', actor: 'Mesh Sync Relay', category: 'sync', message: 'Delivery failed for INC-2026-0140 after 2 attempts (HTTP 503 — retry available).', incidentId: 'INC-2026-0140', componentId: 'cmp-mux' },
      { id: 'act-6', timestamp: '2026-12-13T14:40:00.000Z', actor: 'NDCCC Desk', category: 'playbook', message: 'Completed all 8 playbook steps and resolved INC-2026-0139.', incidentId: 'INC-2026-0139', componentId: 'cmp-can' },
    ];
    for (const a of seedAct) insAct.run(a.id, a.timestamp, JSON.stringify(a));

    db.prepare("INSERT OR REPLACE INTO server_meta (key, value) VALUES ('lastSyncedAt', ?)").run('2026-12-14T07:10:00.000Z');
    db.prepare("INSERT OR REPLACE INTO server_meta (key, value) VALUES ('exportCount', '0')").run();
    db.prepare("INSERT OR REPLACE INTO server_meta (key, value) VALUES ('simulateOutage', 'false')").run();
  }

  const orgCount = db.prepare('SELECT COUNT(*) AS cnt FROM orgs').get().cnt;
  if (orgCount === 0) {
    seedDatabase();
  }

  return {
    db,
    dbPath,
    vaultKey,
    getOrgKeys,
    sealEnvelopesForIncident,
    seedDatabase,
    getMeta: (key, fallback = '') => db.prepare('SELECT value FROM server_meta WHERE key = ?').get(key)?.value ?? fallback,
    setMeta: (key, value) => db.prepare('INSERT OR REPLACE INTO server_meta (key, value) VALUES (?, ?)').run(key, String(value)),
  };
}
