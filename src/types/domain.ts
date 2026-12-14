export type OrgId = 'cc-01' | 'sup-a' | 'sup-b' | 'sup-c';
export type SupplierId = 'sup-a' | 'sup-b' | 'sup-c';

export type ScreenId =
  | 'overview'
  | 'network'
  | 'incidents'
  | 'passports'
  | 'playbook';

export type Severity = 'low' | 'moderate' | 'high' | 'critical';
export type RiskTier = 'low' | 'moderate' | 'high' | 'critical';
export type IncidentStatus = 'triage' | 'investigating' | 'contained' | 'resolved';
export type SyncState = 'synced' | 'pending' | 'syncing' | 'failed';
export type PlaybookStageId = 'evidence' | 'isolate' | 'notify' | 'report';
export type TlpLevel = 'TLP:AMBER' | 'TLP:GREEN' | 'TLP:CLEAR';

export interface ToastMessage {
  id: string;
  kind: 'success' | 'error' | 'warning' | 'info';
  title: string;
  description?: string;
}

export interface Organisation {
  id: OrgId;
  code: string;
  name: string;
  shortName: string;
  role: 'coordination_centre' | 'supplier';
  sector: string;
  tier: string;
  location: string;
  keyId: string;
  nodeStatus: 'nominal' | 'advisory' | 'degraded';
  accent: string;
}

export interface ComponentDeployment {
  supplierId: SupplierId;
  environment: string;
  versionDeployed: string;
  unitCount: number;
  lastVerifiedAt: string;
}

export interface ComponentPassport {
  id: string;
  name: string;
  version: string;
  kind: 'firmware' | 'software';
  category: string;
  originSupplier: string;
  maintainerOrgId: SupplierId;
  sbomFormat: string;
  sbomId: string;
  sha256: string;
  buildSignatureStatus: 'verified' | 'mismatch' | 'review';
  baseRiskScore: number; // 0-100 baseline risk before live incident adjustments
  patchAvailable: boolean;
  recommendedVersion?: string;
  description: string;
  deployments: ComponentDeployment[];
}

export interface Indicator {
  id: string;
  type: 'checksum_drift' | 'signature_mismatch' | 'telemetry_anomaly' | 'config_deviation' | 'policy_violation';
  value: string;
  confidence: 'high' | 'medium' | 'low';
  note: string;
  redacted: boolean;
}

export interface RedactedFieldRecord {
  field: string;
  label: string;
  reason: string;
  originalValue: string; // Synthetic demo data only; UI reveals solely under originator perspective
  redactedValue: string; // Shared across B, C, and Coordination Centre
}

export interface SignatureMetadata {
  algorithm: string;
  keyId: string;
  signerOrgId: SupplierId;
  signerDisplayName: string;
  signedAt: string;
  payloadDigest: string;
  signatureValue: string;
  publicKeyJwk?: JsonWebKey;
  mode: 'webcrypto-ecdsa-p256' | 'deterministic-fallback';
  verified: boolean;
}

export interface TimelineEvent {
  id: string;
  timestamp: string;
  actor: string;
  actorOrgId?: OrgId;
  kind: 'detection' | 'redaction' | 'signature' | 'warning' | 'ack' | 'sync' | 'playbook' | 'status' | 'export';
  message: string;
  detail?: string;
  syncState: SyncState;
}

export interface PartnerWarning {
  supplierId: SupplierId;
  reason: string;
  componentId: string;
  issuedAt: string;
  acknowledgedAt?: string;
  acknowledgedBy?: string;
  status: 'pending' | 'acknowledged';
}

export interface PlaybookStep {
  id: string;
  stage: PlaybookStageId;
  title: string;
  description: string;
  ownerRole: string;
  slaMinutes: number;
  required: boolean;
  completed: boolean;
  completedAt?: string;
  completedBy?: string;
  note: string;
}

export interface IncidentCapsule {
  id: string;
  capsuleHash: string;
  title: string;
  summary: string;
  eventType: string;
  severity: Severity;
  status: IncidentStatus;
  tlp: TlpLevel;
  componentId: string;
  originOrgId: SupplierId;
  reporterAlias: string;
  affectedAssetAlias: string;
  affectedAssetInternal: string;
  detectedAt: string;
  updatedAt: string;
  syncState: SyncState;
  redactionStatus: {
    policyName: string;
    redactedFieldCount: number;
    piiRemoved: boolean;
    topologyMasked: boolean;
    manifestHash: string;
    fields: RedactedFieldRecord[];
  };
  signature: SignatureMetadata;
  indicators: Indicator[];
  partnerWarnings: PartnerWarning[];
  timeline: TimelineEvent[];
  playbook: PlaybookStep[];
}

export interface SyncQueueItem {
  id: string;
  kind: 'capsule_submit' | 'status_update' | 'partner_ack' | 'playbook_step' | 'export_audit';
  incidentId?: string;
  label: string;
  originOrgId: OrgId;
  createdAt: string;
  lastAttemptAt?: string;
  payloadHash: string;
  retries: number;
  status: 'pending' | 'syncing' | 'failed';
  errorMessage?: string;
}

export interface ActivityItem {
  id: string;
  timestamp: string;
  actor: string;
  category: 'incident' | 'warning' | 'sync' | 'playbook' | 'crypto' | 'export';
  message: string;
  incidentId?: string;
  componentId?: string;
}

/**
 * Only public key metadata is stored in React state / localStorage.
 * Private ECDSA signing keys stay non-extractable in memory for the session.
 */
export interface SupplierKeyRecord {
  orgId: SupplierId;
  keyId: string;
  algorithm: string;
  mode: 'webcrypto-ecdsa-p256' | 'deterministic-fallback';
  publicKeyJwk?: JsonWebKey;
}

export interface RakshaMeshState {
  version: number;
  activeActor: OrgId;
  activeScreen: ScreenId;
  selectedIncidentId: string;
  selectedComponentId: string;
  isOffline: boolean;
  isSyncing: boolean;
  simulateSyncFailure: boolean;
  lastSyncedAt: string;
  incidents: IncidentCapsule[];
  components: ComponentPassport[];
  syncQueue: SyncQueueItem[];
  activity: ActivityItem[];
  keys: Record<SupplierId, SupplierKeyRecord>;
  exportCount: number;
  bannerDismissed: boolean;
}

export interface NewEventDraft {
  originOrgId: SupplierId;
  componentId: string;
  title: string;
  eventType: string;
  severity: Severity;
  summary: string;
  affectedAssetInternal: string;
  affectedAssetAlias: string;
  internalHostIp: string;
  operatorBadge: string;
  facilityBay: string;
  indicatorValue: string;
  indicatorType: Indicator['type'];
  indicatorNote: string;
}
