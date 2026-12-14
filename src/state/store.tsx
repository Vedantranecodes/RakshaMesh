import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  buildInitialState,
  createDefaultPlaybook,
  INITIAL_INCIDENTS,
  ORGANISATIONS,
} from '../data/seed';
import type {
  ActivityItem,
  IncidentCapsule,
  IncidentStatus,
  NewEventDraft,
  OrgId,
  RakshaMeshState,
  RedactedFieldRecord,
  ScreenId,
  SupplierId,
  SupplierKeyRecord,
  SyncQueueItem,
  SyncState,
} from '../types/domain';
import {
  canonicalFromIncident,
  generateSupplierKey,
  redactFreeText,
  sha256Hex,
  signCanonicalPayload,
} from '../utils/crypto';
import { getOrgById } from '../utils/risk';

const STORAGE_KEY = 'rakshamesh_state_v1';

interface RakshaMeshContextValue {
  state: RakshaMeshState;
  orgs: typeof ORGANISATIONS;
  setActiveActor: (orgId: OrgId) => void;
  setActiveScreen: (screen: ScreenId) => void;
  openIncident: (incidentId: string) => void;
  openComponent: (componentId: string) => void;
  openPlaybookForIncident: (incidentId: string) => void;
  toggleOffline: () => void;
  syncNow: () => Promise<void>;
  submitSuspiciousEvent: (draft: NewEventDraft) => Promise<IncidentCapsule>;
  updateIncidentStatus: (incidentId: string, status: IncidentStatus) => void;
  acknowledgeWarning: (incidentId: string, supplierId: SupplierId) => void;
  togglePlaybookStep: (incidentId: string, stepId: string) => void;
  updatePlaybookNote: (incidentId: string, stepId: string, note: string) => void;
  recordExportAudit: (incidentId: string, format: 'JSON' | 'Markdown' | 'Print') => void;
  dismissBanner: () => void;
  resetDemo: () => Promise<void>;
}

const RakshaMeshContext = createContext<RakshaMeshContextValue | null>(null);

function loadPersistedState(): RakshaMeshState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return buildInitialState();
    const parsed = JSON.parse(raw) as Partial<RakshaMeshState>;
    if (!parsed || parsed.version !== 1 || !Array.isArray(parsed.incidents) || !Array.isArray(parsed.components)) {
      return buildInitialState();
    }
    return {
      ...buildInitialState(),
      ...parsed,
      isSyncing: false,
    };
  } catch {
    return buildInitialState();
  }
}

function makeId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function nextIncidentId(incidents: IncidentCapsule[]): string {
  const nums = incidents
    .map((inc) => {
      const m = inc.id.match(/(\d+)$/);
      return m ? parseInt(m[1], 10) : 140;
    })
    .filter((n) => !Number.isNaN(n));
  const max = nums.length > 0 ? Math.max(...nums) : 142;
  return `INC-2026-${String(max + 1).padStart(4, '0')}`;
}

export const RakshaMeshProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [state, setState] = useState<RakshaMeshState>(() => loadPersistedState());
  const hydratedRef = useRef(false);

  // Persist to localStorage for offline-first durability
  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...state, isSyncing: false }));
    } catch {
      // Ignore storage quota errors in restricted sandboxes
    }
  }, [state]);

  // Hydrate real Web Crypto ECDSA P-256 keys once and sign seeded capsules if placeholders exist
  useEffect(() => {
    if (hydratedRef.current) return;
    hydratedRef.current = true;

    const hydrateCrypto = async () => {
      const supplierIds: SupplierId[] = ['sup-a', 'sup-b', 'sup-c'];
      const updatedKeys: Record<SupplierId, SupplierKeyRecord> = { ...state.keys };
      let keysChanged = false;

      for (const id of supplierIds) {
        const existing = updatedKeys[id];
        if (!existing || !existing.privateKeyJwk || !existing.publicKeyJwk) {
          updatedKeys[id] = await generateSupplierKey(id);
          keysChanged = true;
        }
      }

      const seedSigMissing = state.incidents.some((inc) =>
        inc.signature.signatureValue.startsWith('DEMO-SEED-SIGNATURE'),
      );

      if (!keysChanged && !seedSigMissing) return;

      const updatedIncidents = await Promise.all(
        state.incidents.map(async (inc) => {
          if (!inc.signature.signatureValue.startsWith('DEMO-SEED-SIGNATURE')) return inc;
          const keyRecord = updatedKeys[inc.originOrgId];
          const org = getOrgById(ORGANISATIONS, inc.originOrgId);
          const payload = canonicalFromIncident(inc);
          const signature = await signCanonicalPayload(
            payload,
            keyRecord,
            `${org.name} (Signing Enclave)`,
            inc.signature.signedAt,
          );
          return { ...inc, signature };
        }),
      );

      setState((prev) => ({
        ...prev,
        keys: updatedKeys,
        incidents: prev.incidents.map((cur) => {
          const match = updatedIncidents.find((u) => u.id === cur.id);
          if (match && cur.signature.signatureValue.startsWith('DEMO-SEED-SIGNATURE')) {
            return { ...cur, signature: match.signature };
          }
          return cur;
        }),
      }));
    };

    void hydrateCrypto();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const setActiveActor = useCallback((orgId: OrgId) => {
    setState((prev) => ({ ...prev, activeActor: orgId }));
  }, []);

  const setActiveScreen = useCallback((screen: ScreenId) => {
    setState((prev) => ({ ...prev, activeScreen: screen }));
  }, []);

  const openIncident = useCallback((incidentId: string) => {
    setState((prev) => ({
      ...prev,
      selectedIncidentId: incidentId,
      activeScreen: 'incidents',
    }));
  }, []);

  const openComponent = useCallback((componentId: string) => {
    setState((prev) => ({
      ...prev,
      selectedComponentId: componentId,
      activeScreen: 'passports',
    }));
  }, []);

  const openPlaybookForIncident = useCallback((incidentId: string) => {
    setState((prev) => ({
      ...prev,
      selectedIncidentId: incidentId,
      activeScreen: 'playbook',
    }));
  }, []);

  const toggleOffline = useCallback(() => {
    setState((prev) => {
      const nextOffline = !prev.isOffline;
      const actor = getOrgById(ORGANISATIONS, prev.activeActor);
      const item: ActivityItem = {
        id: makeId('act'),
        timestamp: new Date().toISOString(),
        actor: actor.shortName,
        category: 'sync',
        message: nextOffline
          ? 'Switched node to OFFLINE / air-gapped mode. Changes will queue locally.'
          : `Link restored to ONLINE mode${prev.syncQueue.length > 0 ? ` (${prev.syncQueue.length} item${prev.syncQueue.length === 1 ? '' : 's'} ready to sync).` : '.'}`,
      };
      return {
        ...prev,
        isOffline: nextOffline,
        activity: [item, ...prev.activity].slice(0, 60),
      };
    });
  }, []);

  const syncNow = useCallback(async () => {
    setState((prev) => {
      if (prev.isOffline || prev.isSyncing) return prev;
      return { ...prev, isSyncing: true };
    });

    await new Promise((resolve) => window.setTimeout(resolve, 700));

    setState((prev) => {
      if (prev.isOffline) return { ...prev, isSyncing: false };
      const now = new Date().toISOString();
      const flushedCount = prev.syncQueue.length;
      const actor = getOrgById(ORGANISATIONS, prev.activeActor);

      const updatedIncidents = prev.incidents.map((inc) => {
        const hadQueued = inc.syncState === 'queued' || inc.timeline.some((t) => t.syncState === 'queued');
        if (!hadQueued) return inc;
        return {
          ...inc,
          syncState: 'synced' as const,
          timeline: [
            ...inc.timeline.map((t) => ({ ...t, syncState: 'synced' as const })),
            {
              id: makeId('tl'),
              timestamp: now,
              actor: 'Mesh Sync Relay',
              actorOrgId: 'cc-01' as const,
              kind: 'sync' as const,
              message: `Synchronised offline capsule updates (${flushedCount} queued operation${flushedCount === 1 ? '' : 's'} reconciled).`,
              syncState: 'synced' as const,
            },
          ],
        };
      });

      const act: ActivityItem = {
        id: makeId('act'),
        timestamp: now,
        actor: actor.shortName,
        category: 'sync',
        message:
          flushedCount > 0
            ? `Reconciled ${flushedCount} queued offline operation${flushedCount === 1 ? '' : 's'} with coordination mesh.`
            : 'Verified mesh state — all capsules already synchronised.',
      };

      return {
        ...prev,
        isSyncing: false,
        lastSyncedAt: now,
        syncQueue: [],
        incidents: updatedIncidents,
        activity: [act, ...prev.activity].slice(0, 60),
      };
    });
  }, []);

  const submitSuspiciousEvent = useCallback(
    async (draft: NewEventDraft): Promise<IncidentCapsule> => {
      const now = new Date().toISOString();
      const originOrg = getOrgById(ORGANISATIONS, draft.originOrgId);
      const component = state.components.find((c) => c.id === draft.componentId) ?? state.components[0];
      const newId = nextIncidentId(state.incidents);
      const isOffline = state.isOffline;
      const syncState: SyncState = isOffline ? 'queued' : 'synced';

      const { sanitized: redactedSummary, replacements } = redactFreeText(draft.summary);
      const redactedFields: RedactedFieldRecord[] = [
        {
          field: 'affectedAssetInternal',
          label: 'Internal Asset Tag',
          reason: 'Facility hostname & asset topology masking',
          originalValue: draft.affectedAssetInternal.trim() || 'INTERNAL-ASSET-01',
          redactedValue: draft.affectedAssetAlias.trim() || 'Protected Subsystem Class [REDACTED]',
        },
        {
          field: 'internalHostIp',
          label: 'Internal Management IP',
          reason: 'Private network addressing removed',
          originalValue: draft.internalHostIp.trim() || '10.0.0.12',
          redactedValue: '[REDACTED-IP]',
        },
        {
          field: 'operatorBadge',
          label: 'Reporting Operator ID',
          reason: 'Personal identifier scrubbing',
          originalValue: draft.operatorBadge.trim() || 'BADGE-ANON-01',
          redactedValue: '[REDACTED-OPERATOR]',
        },
        {
          field: 'facilityBay',
          label: 'Facility Location',
          reason: 'Physical site anonymity',
          originalValue: draft.facilityBay.trim() || 'LAB-SECTOR-1',
          redactedValue: '[REDACTED-FACILITY]',
        },
      ];

      const manifestHash = await sha256Hex(
        JSON.stringify(redactedFields.map((f) => ({ field: f.field, reason: f.reason, out: f.redactedValue }))),
      );

      const suffixMap: Record<SupplierId, string> = {
        'sup-a': '#KAV-74',
        'sup-b': '#BPE-92',
        'sup-c': '#SDW-41',
      };
      const reporterAlias = `Tier-1 Supplier (Anonymised · Hash ${suffixMap[draft.originOrgId]})`;

      const canonical = JSON.stringify({
        id: newId,
        title: draft.title.trim(),
        componentId: component.id,
        severity: draft.severity,
        tlp: 'TLP:AMBER',
        affectedAssetAlias: draft.affectedAssetAlias.trim() || 'Protected Subsystem Class [REDACTED]',
        reporterAlias,
        detectedAt: now,
        summary: redactedSummary,
        redactionManifestHash: manifestHash,
        indicatorValues: [draft.indicatorValue.trim()].sort(),
      });

      const keyRecord = state.keys[draft.originOrgId] ?? (await generateSupplierKey(draft.originOrgId));
      const signature = await signCanonicalPayload(
        canonical,
        keyRecord,
        `${originOrg.name} (Signing Enclave)`,
        now,
      );

      const affectedPartners = component.deployments
        .map((d) => d.supplierId)
        .filter((sid): sid is SupplierId => sid !== draft.originOrgId);

      const partnerWarnings = affectedPartners.map((partnerId) => {
        const deployment = component.deployments.find((d) => d.supplierId === partnerId);
        return {
          supplierId: partnerId,
          componentId: component.id,
          reason: `Shares ${component.name} ${component.version} across ${deployment?.unitCount ?? 1} deployed units (${deployment?.environment ?? 'production'}).`,
          issuedAt: now,
          status: 'pending' as const,
        };
      });

      const capsuleHash = await sha256Hex(`${newId}:${signature.payloadDigest}:${manifestHash}`);

      const newCapsule: IncidentCapsule = {
        id: newId,
        capsuleHash,
        title: draft.title.trim(),
        summary: redactedSummary,
        eventType: draft.eventType,
        severity: draft.severity,
        status: 'triage',
        tlp: 'TLP:AMBER',
        componentId: component.id,
        originOrgId: draft.originOrgId,
        reporterAlias,
        affectedAssetAlias: draft.affectedAssetAlias.trim() || 'Protected Subsystem Class [REDACTED]',
        affectedAssetInternal: draft.affectedAssetInternal.trim() || 'INTERNAL-ASSET-01',
        detectedAt: now,
        updatedAt: now,
        syncState,
        redactionStatus: {
          policyName: 'RM-PRIV-STRICT v2.1',
          redactedFieldCount: redactedFields.length + replacements,
          piiRemoved: true,
          topologyMasked: true,
          manifestHash,
          fields: redactedFields,
        },
        signature,
        indicators: [
          {
            id: makeId('ind'),
            type: draft.indicatorType,
            value: draft.indicatorValue.trim(),
            confidence: 'high',
            note: draft.indicatorNote.trim() || 'Reported during defensive integrity check.',
            redacted: false,
          },
        ],
        partnerWarnings,
        timeline: [
          {
            id: makeId('tl'),
            timestamp: now,
            actor: `${originOrg.shortName} Local Sensor`,
            actorOrgId: draft.originOrgId,
            kind: 'detection',
            message: `Suspicious defensive event submitted for ${component.name} ${component.version}.`,
            syncState,
          },
          {
            id: makeId('tl'),
            timestamp: now,
            actor: 'RakshaMesh Redaction Engine',
            actorOrgId: draft.originOrgId,
            kind: 'redaction',
            message: `${redactedFields.length + replacements} sensitive fields/tokens scrubbed (${replacements} inline summary token${replacements === 1 ? '' : 's'}).`,
            syncState,
          },
          {
            id: makeId('tl'),
            timestamp: now,
            actor: `Signing Enclave (${signature.keyId})`,
            actorOrgId: draft.originOrgId,
            kind: 'signature',
            message: `Capsule signed with ${signature.algorithm}.`,
            detail: `Digest: ${signature.payloadDigest.slice(0, 16)}…`,
            syncState,
          },
          ...(partnerWarnings.length > 0
            ? [
                {
                  id: makeId('tl'),
                  timestamp: now,
                  actor: 'NDCCC Graph Correlator',
                  actorOrgId: 'cc-01' as const,
                  kind: 'warning' as const,
                  message: `Automated warnings generated for ${partnerWarnings
                    .map((w) => getOrgById(ORGANISATIONS, w.supplierId).shortName)
                    .join(' and ')} on shared component ${component.name}.`,
                  syncState,
                },
              ]
            : []),
          ...(isOffline
            ? [
                {
                  id: makeId('tl'),
                  timestamp: now,
                  actor: 'Offline Sync Queue',
                  actorOrgId: draft.originOrgId,
                  kind: 'sync' as const,
                  message: 'Node is offline — capsule persisted locally and queued for coordination mesh sync.',
                  syncState: 'queued' as const,
                },
              ]
            : []),
        ],
        playbook: createDefaultPlaybook(['ev-1', 'ev-2', ...(partnerWarnings.length > 0 ? ['not-1'] : [])], now),
      };

      const queueItem: SyncQueueItem | null = isOffline
        ? {
            id: makeId('q'),
            kind: 'capsule_submit',
            incidentId: newId,
            label: `Submit redacted capsule ${newId} (${component.name})`,
            originOrgId: draft.originOrgId,
            createdAt: now,
            payloadHash: capsuleHash,
            retries: 0,
          }
        : null;

      const partnerNames = partnerWarnings
        .map((w) => getOrgById(ORGANISATIONS, w.supplierId).shortName)
        .join(', ');

      setState((prev) => ({
        ...prev,
        selectedIncidentId: newId,
        selectedComponentId: component.id,
        activeScreen: 'incidents',
        lastSyncedAt: isOffline ? prev.lastSyncedAt : now,
        incidents: [newCapsule, ...prev.incidents],
        components: prev.components.map((c) =>
          c.id === component.id && draft.indicatorType === 'checksum_drift'
            ? { ...c, buildSignatureStatus: 'mismatch' as const }
            : c.id === component.id && draft.severity === 'critical'
              ? { ...c, buildSignatureStatus: 'review' as const }
              : c,
        ),
        syncQueue: queueItem ? [queueItem, ...prev.syncQueue] : prev.syncQueue,
        activity: [
          {
            id: makeId('act'),
            timestamp: now,
            actor: originOrg.shortName,
            category: 'incident' as const,
            message: `Created redacted, signed capsule ${newId} for ${component.name}${
              partnerWarnings.length > 0 ? ` — warned ${partnerNames}` : ''
            }${isOffline ? ' (queued offline)' : ''}.`,
            incidentId: newId,
            componentId: component.id,
          },
          ...prev.activity,
        ].slice(0, 60),
      }));

      return newCapsule;
    },
    [state.components, state.incidents, state.isOffline, state.keys],
  );

  const updateIncidentStatus = useCallback((incidentId: string, status: IncidentStatus) => {
    setState((prev) => {
      const now = new Date().toISOString();
      const actor = getOrgById(ORGANISATIONS, prev.activeActor);
      const syncState: SyncState = prev.isOffline ? 'queued' : 'synced';
      const target = prev.incidents.find((i) => i.id === incidentId);
      if (!target || target.status === status) return prev;

      const queueItem: SyncQueueItem | null = prev.isOffline
        ? {
            id: makeId('q'),
            kind: 'status_update',
            incidentId,
            label: `Update ${incidentId} status → ${status.toUpperCase()}`,
            originOrgId: prev.activeActor,
            createdAt: now,
            payloadHash: target.capsuleHash,
            retries: 0,
          }
        : null;

      return {
        ...prev,
        lastSyncedAt: prev.isOffline ? prev.lastSyncedAt : now,
        incidents: prev.incidents.map((inc) =>
          inc.id === incidentId
            ? {
                ...inc,
                status,
                updatedAt: now,
                syncState: prev.isOffline ? 'queued' : inc.syncState,
                timeline: [
                  ...inc.timeline,
                  {
                    id: makeId('tl'),
                    timestamp: now,
                    actor: actor.shortName,
                    actorOrgId: prev.activeActor,
                    kind: 'status',
                    message: `Incident status updated from ${inc.status.toUpperCase()} to ${status.toUpperCase()}.`,
                    syncState,
                  },
                ],
              }
            : inc,
        ),
        syncQueue: queueItem ? [queueItem, ...prev.syncQueue] : prev.syncQueue,
        activity: [
          {
            id: makeId('act'),
            timestamp: now,
            actor: actor.shortName,
            category: 'incident' as const,
            message: `Moved ${incidentId} to ${status.toUpperCase()}${prev.isOffline ? ' (queued offline)' : ''}.`,
            incidentId,
          },
          ...prev.activity,
        ].slice(0, 60),
      };
    });
  }, []);

  const acknowledgeWarning = useCallback((incidentId: string, supplierId: SupplierId) => {
    setState((prev) => {
      const now = new Date().toISOString();
      const org = getOrgById(ORGANISATIONS, supplierId);
      const syncState: SyncState = prev.isOffline ? 'queued' : 'synced';
      const target = prev.incidents.find((i) => i.id === incidentId);
      if (!target) return prev;

      const queueItem: SyncQueueItem | null = prev.isOffline
        ? {
            id: makeId('q'),
            kind: 'partner_ack',
            incidentId,
            label: `${org.shortName} acknowledged warning on ${incidentId}`,
            originOrgId: supplierId,
            createdAt: now,
            payloadHash: target.capsuleHash,
            retries: 0,
          }
        : null;

      return {
        ...prev,
        lastSyncedAt: prev.isOffline ? prev.lastSyncedAt : now,
        incidents: prev.incidents.map((inc) =>
          inc.id === incidentId
            ? {
                ...inc,
                updatedAt: now,
                partnerWarnings: inc.partnerWarnings.map((w) =>
                  w.supplierId === supplierId
                    ? {
                        ...w,
                        status: 'acknowledged',
                        acknowledgedAt: now,
                        acknowledgedBy: `${org.name} Duty Officer`,
                      }
                    : w,
                ),
                timeline: [
                  ...inc.timeline,
                  {
                    id: makeId('tl'),
                    timestamp: now,
                    actor: org.name,
                    actorOrgId: supplierId,
                    kind: 'ack',
                    message: `${org.shortName} acknowledged shared-component warning and began local digest verification.`,
                    syncState,
                  },
                ],
              }
            : inc,
        ),
        syncQueue: queueItem ? [queueItem, ...prev.syncQueue] : prev.syncQueue,
        activity: [
          {
            id: makeId('act'),
            timestamp: now,
            actor: org.shortName,
            category: 'warning' as const,
            message: `Acknowledged warning for ${incidentId}${prev.isOffline ? ' (queued offline)' : ''}.`,
            incidentId,
            componentId: target.componentId,
          },
          ...prev.activity,
        ].slice(0, 60),
      };
    });
  }, []);

  const togglePlaybookStep = useCallback((incidentId: string, stepId: string) => {
    setState((prev) => {
      const now = new Date().toISOString();
      const actor = getOrgById(ORGANISATIONS, prev.activeActor);
      const syncState: SyncState = prev.isOffline ? 'queued' : 'synced';
      const target = prev.incidents.find((i) => i.id === incidentId);
      const step = target?.playbook.find((s) => s.id === stepId);
      if (!target || !step) return prev;
      const nextDone = !step.completed;

      const queueItem: SyncQueueItem | null = prev.isOffline
        ? {
            id: makeId('q'),
            kind: 'playbook_step',
            incidentId,
            label: `${nextDone ? 'Complete' : 'Reopen'} playbook step "${step.title}" (${incidentId})`,
            originOrgId: prev.activeActor,
            createdAt: now,
            payloadHash: target.capsuleHash,
            retries: 0,
          }
        : null;

      return {
        ...prev,
        lastSyncedAt: prev.isOffline ? prev.lastSyncedAt : now,
        incidents: prev.incidents.map((inc) =>
          inc.id === incidentId
            ? {
                ...inc,
                updatedAt: now,
                playbook: inc.playbook.map((s) =>
                  s.id === stepId
                    ? {
                        ...s,
                        completed: nextDone,
                        completedAt: nextDone ? now : undefined,
                        completedBy: nextDone ? actor.shortName : undefined,
                      }
                    : s,
                ),
                timeline: [
                  ...inc.timeline,
                  {
                    id: makeId('tl'),
                    timestamp: now,
                    actor: actor.shortName,
                    actorOrgId: prev.activeActor,
                    kind: 'playbook',
                    message: `${nextDone ? 'Completed' : 'Reopened'} playbook step: ${step.title}.`,
                    syncState,
                  },
                ],
              }
            : inc,
        ),
        syncQueue: queueItem ? [queueItem, ...prev.syncQueue] : prev.syncQueue,
        activity: [
          {
            id: makeId('act'),
            timestamp: now,
            actor: actor.shortName,
            category: 'playbook' as const,
            message: `${nextDone ? 'Completed' : 'Reopened'} "${step.title}" on ${incidentId}.`,
            incidentId,
          },
          ...prev.activity,
        ].slice(0, 60),
      };
    });
  }, []);

  const updatePlaybookNote = useCallback((incidentId: string, stepId: string, note: string) => {
    setState((prev) => ({
      ...prev,
      incidents: prev.incidents.map((inc) =>
        inc.id === incidentId
          ? {
              ...inc,
              playbook: inc.playbook.map((s) => (s.id === stepId ? { ...s, note } : s)),
            }
          : inc,
      ),
    }));
  }, []);

  const recordExportAudit = useCallback((incidentId: string, format: 'JSON' | 'Markdown' | 'Print') => {
    setState((prev) => {
      const now = new Date().toISOString();
      const actor = getOrgById(ORGANISATIONS, prev.activeActor);
      const syncState: SyncState = prev.isOffline ? 'queued' : 'synced';
      return {
        ...prev,
        exportCount: prev.exportCount + 1,
        incidents: prev.incidents.map((inc) =>
          inc.id === incidentId
            ? {
                ...inc,
                playbook: inc.playbook.map((s) =>
                  s.id === 'rep-2' && !s.completed
                    ? { ...s, completed: true, completedAt: now, completedBy: actor.shortName }
                    : s,
                ),
                timeline: [
                  ...inc.timeline,
                  {
                    id: makeId('tl'),
                    timestamp: now,
                    actor: actor.shortName,
                    actorOrgId: prev.activeActor,
                    kind: 'export',
                    message: `Exported redacted structured incident summary (${format}).`,
                    syncState,
                  },
                ],
              }
            : inc,
        ),
        activity: [
          {
            id: makeId('act'),
            timestamp: now,
            actor: actor.shortName,
            category: 'export' as const,
            message: `Exported ${format} summary for ${incidentId}.`,
            incidentId,
          },
          ...prev.activity,
        ].slice(0, 60),
      };
    });
  }, []);

  const dismissBanner = useCallback(() => {
    setState((prev) => ({ ...prev, bannerDismissed: true }));
  }, []);

  const resetDemo = useCallback(async () => {
    const fresh = buildInitialState();
    const supplierIds: SupplierId[] = ['sup-a', 'sup-b', 'sup-c'];
    const keys: Record<SupplierId, SupplierKeyRecord> = { ...fresh.keys };
    for (const id of supplierIds) {
      keys[id] = await generateSupplierKey(id);
    }
    const signedIncidents = await Promise.all(
      INITIAL_INCIDENTS.map(async (inc) => {
        const org = getOrgById(ORGANISATIONS, inc.originOrgId);
        const signature = await signCanonicalPayload(
          canonicalFromIncident(inc),
          keys[inc.originOrgId],
          `${org.name} (Signing Enclave)`,
          inc.signature.signedAt,
        );
        return { ...inc, signature };
      }),
    );
    const resetState: RakshaMeshState = { ...fresh, keys, incidents: signedIncidents };
    setState(resetState);
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(resetState));
    } catch {
      // Ignore
    }
  }, []);

  const value = useMemo<RakshaMeshContextValue>(
    () => ({
      state,
      orgs: ORGANISATIONS,
      setActiveActor,
      setActiveScreen,
      openIncident,
      openComponent,
      openPlaybookForIncident,
      toggleOffline,
      syncNow,
      submitSuspiciousEvent,
      updateIncidentStatus,
      acknowledgeWarning,
      togglePlaybookStep,
      updatePlaybookNote,
      recordExportAudit,
      dismissBanner,
      resetDemo,
    }),
    [
      state,
      setActiveActor,
      setActiveScreen,
      openIncident,
      openComponent,
      openPlaybookForIncident,
      toggleOffline,
      syncNow,
      submitSuspiciousEvent,
      updateIncidentStatus,
      acknowledgeWarning,
      togglePlaybookStep,
      updatePlaybookNote,
      recordExportAudit,
      dismissBanner,
      resetDemo,
    ],
  );

  return <RakshaMeshContext.Provider value={value}>{children}</RakshaMeshContext.Provider>;
};

export function useRakshaMesh(): RakshaMeshContextValue {
  const ctx = useContext(RakshaMeshContext);
  if (!ctx) throw new Error('useRakshaMesh must be used inside RakshaMeshProvider');
  return ctx;
}
