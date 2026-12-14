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
  ToastMessage,
} from '../types/domain';
import {
  canonicalCapsulePayload,
  canonicalFromIncident,
  generateSupplierKey,
  redactFreeText,
  sha256Hex,
  signCanonicalPayload,
} from '../utils/crypto';
import { getOrgById } from '../utils/risk';

const STORAGE_KEY = 'rakshamesh_state_v2';

interface RakshaMeshContextValue {
  state: RakshaMeshState;
  orgs: typeof ORGANISATIONS;
  toasts: ToastMessage[];
  pushToast: (toast: Omit<ToastMessage, 'id'>) => void;
  dismissToast: (id: string) => void;
  setActiveActor: (orgId: OrgId) => void;
  setActiveScreen: (screen: ScreenId) => void;
  openIncident: (incidentId: string) => void;
  openComponent: (componentId: string) => void;
  openPlaybookForIncident: (incidentId: string) => void;
  toggleOffline: () => void;
  toggleSimulateSyncFailure: () => void;
  syncNow: () => Promise<void>;
  retrySyncItem: (queueId: string) => Promise<void>;
  discardQueueItem: (queueId: string) => void;
  submitSuspiciousEvent: (draft: NewEventDraft) => Promise<IncidentCapsule>;
  updateIncidentStatus: (incidentId: string, status: IncidentStatus) => void;
  acknowledgeWarning: (incidentId: string, supplierId: SupplierId) => void;
  togglePlaybookStep: (incidentId: string, stepId: string) => void;
  updatePlaybookNote: (incidentId: string, stepId: string, note: string) => void;
  recordExportAudit: (incidentId: string, format: 'JSON' | 'Markdown' | 'Print', clean?: boolean) => void;
  dismissBanner: () => void;
  resetDemo: () => Promise<void>;
}

const RakshaMeshContext = createContext<RakshaMeshContextValue | null>(null);

function loadPersistedState(): { initial: RakshaMeshState; recoveredFromError: boolean } {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { initial: buildInitialState(), recoveredFromError: false };
    const parsed = JSON.parse(raw) as Partial<RakshaMeshState>;
    if (
      !parsed ||
      parsed.version !== 2 ||
      !Array.isArray(parsed.incidents) ||
      !Array.isArray(parsed.components)
    ) {
      return { initial: buildInitialState(), recoveredFromError: true };
    }
    return {
      initial: {
        ...buildInitialState(),
        ...parsed,
        isSyncing: false,
        syncQueue: Array.isArray(parsed.syncQueue)
          ? parsed.syncQueue.map((q) => ({
              ...q,
              status: q.status === 'syncing' ? 'pending' : (q.status ?? 'pending'),
            }))
          : [],
      },
      recoveredFromError: false,
    };
  } catch {
    return { initial: buildInitialState(), recoveredFromError: true };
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
  const loaded = useMemo(() => loadPersistedState(), []);
  const [state, setState] = useState<RakshaMeshState>(loaded.initial);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const hydratedRef = useRef(false);
  const privateKeysRef = useRef<Partial<Record<SupplierId, CryptoKey>>>({});

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback((toast: Omit<ToastMessage, 'id'>) => {
    const id = makeId('toast');
    setToasts((prev) => [...prev.slice(-3), { ...toast, id }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  useEffect(() => {
    if (loaded.recoveredFromError) {
      pushToast({
        kind: 'warning',
        title: 'Local demo store restored',
        description: 'Corrupted or outdated local data was reset to seeded demo state.',
      });
    }
  }, [loaded.recoveredFromError, pushToast]);

  // Persist to localStorage without ever storing private ECDSA signing keys
  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...state, isSyncing: false }));
    } catch {
      // Storage quota errors are non-fatal in restricted sandboxes
    }
  }, [state]);

  // Generate non-extractable in-memory ECDSA P-256 keys once and sign placeholder seeded capsules
  useEffect(() => {
    if (hydratedRef.current) return;
    hydratedRef.current = true;

    const hydrateCrypto = async () => {
      const supplierIds: SupplierId[] = ['sup-a', 'sup-b', 'sup-c'];
      const updatedKeys: Record<SupplierId, SupplierKeyRecord> = { ...state.keys };

      for (const id of supplierIds) {
        const generated = await generateSupplierKey(id);
        updatedKeys[id] = generated.record;
        if (generated.privateKey) {
          privateKeysRef.current[id] = generated.privateKey;
        }
      }

      const seedSigMissing = state.incidents.some((inc) =>
        inc.signature.signatureValue.startsWith('DEMO-SEED-SIGNATURE'),
      );

      if (!seedSigMissing) {
        setState((prev) => ({ ...prev, keys: updatedKeys }));
        return;
      }

      const updatedIncidents = await Promise.all(
        state.incidents.map(async (inc) => {
          if (!inc.signature.signatureValue.startsWith('DEMO-SEED-SIGNATURE')) return inc;
          const keyRecord = updatedKeys[inc.originOrgId];
          const org = getOrgById(ORGANISATIONS, inc.originOrgId);
          const payload = canonicalFromIncident(inc);
          const signature = await signCanonicalPayload(
            payload,
            keyRecord,
            privateKeysRef.current[inc.originOrgId],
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
          ? 'Switched node to OFFLINE / air-gapped mode. New updates queue locally.'
          : `Link restored to ONLINE mode${prev.syncQueue.length > 0 ? ` (${prev.syncQueue.length} item${prev.syncQueue.length === 1 ? '' : 's'} ready to sync).` : '.'}`,
      };
      return {
        ...prev,
        isOffline: nextOffline,
        activity: [item, ...prev.activity].slice(0, 80),
      };
    });
    pushToast({
      kind: state.isOffline ? 'success' : 'warning',
      title: state.isOffline ? 'Mesh link restored (Online)' : 'Air-gapped Offline mode active',
      description: state.isOffline
        ? 'Queued capsules can now be synchronised with the coordination hub.'
        : 'All new actions are signed locally and held in the sync outbox.',
    });
  }, [pushToast, state.isOffline]);

  const toggleSimulateSyncFailure = useCallback(() => {
    setState((prev) => ({ ...prev, simulateSyncFailure: !prev.simulateSyncFailure }));
  }, []);

  const executeSync = useCallback(
    async (targetIds?: string[]) => {
      if (state.isOffline) {
        pushToast({
          kind: 'warning',
          title: 'Cannot sync while offline',
          description: 'Reconnect the mesh link before retrying queued items.',
        });
        return;
      }

      const candidates = targetIds
        ? state.syncQueue.filter((q) => targetIds.includes(q.id))
        : state.syncQueue;

      if (candidates.length === 0) {
        pushToast({
          kind: 'info',
          title: 'Already synchronised',
          description: 'There are no pending or failed operations in the outbox.',
        });
        return;
      }

      const candidateIds = new Set(candidates.map((c) => c.id));
      const candidateIncidentIds = new Set(
        candidates.map((c) => c.incidentId).filter((x): x is string => Boolean(x)),
      );

      setState((prev) => ({
        ...prev,
        isSyncing: true,
        syncQueue: prev.syncQueue.map((q) =>
          candidateIds.has(q.id) ? { ...q, status: 'syncing' as const } : q,
        ),
        incidents: prev.incidents.map((inc) =>
          candidateIncidentIds.has(inc.id) ? { ...inc, syncState: 'syncing' as const } : inc,
        ),
      }));

      await new Promise((resolve) => window.setTimeout(resolve, 650));

      const now = new Date().toISOString();
      const shouldFail = state.simulateSyncFailure;

      if (shouldFail) {
        setState((prev) => {
          const actor = getOrgById(ORGANISATIONS, prev.activeActor);
          return {
            ...prev,
            isSyncing: false,
            syncQueue: prev.syncQueue.map((q) =>
              candidateIds.has(q.id)
                ? {
                    ...q,
                    status: 'failed' as const,
                    retries: q.retries + 1,
                    lastAttemptAt: now,
                    errorMessage: 'Relay HTTP 503 — coordination hub unreachable (simulated).',
                  }
                : q,
            ),
            incidents: prev.incidents.map((inc) =>
              candidateIncidentIds.has(inc.id)
                ? {
                    ...inc,
                    syncState: 'failed' as const,
                    timeline: [
                      ...inc.timeline,
                      {
                        id: makeId('tl'),
                        timestamp: now,
                        actor: 'Mesh Sync Relay',
                        actorOrgId: 'cc-01' as const,
                        kind: 'sync' as const,
                        message:
                          'Sync attempt failed (HTTP 503 simulated relay outage). Item retained safely for retry.',
                        syncState: 'failed' as const,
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
                category: 'sync' as const,
                message: `Sync failed for ${candidateIds.size} item${candidateIds.size === 1 ? '' : 's'} (simulated HTTP 503 relay outage).`,
              },
              ...prev.activity,
            ].slice(0, 80),
          };
        });
        pushToast({
          kind: 'error',
          title: 'Sync relay failed (HTTP 503 simulated)',
          description: `${candidateIds.size} item${candidateIds.size === 1 ? '' : 's'} marked Failed. Turn off "Simulate relay outage" and retry.`,
        });
        return;
      }

      setState((prev) => {
        const actor = getOrgById(ORGANISATIONS, prev.activeActor);
        const remainingQueue = prev.syncQueue.filter((q) => !candidateIds.has(q.id));
        const stillQueuedIncidents = new Set(
          remainingQueue.map((q) => q.incidentId).filter((x): x is string => Boolean(x)),
        );

        const updatedIncidents = prev.incidents.map((inc) => {
          if (!candidateIncidentIds.has(inc.id)) return inc;
          const nextIncSync: SyncState = stillQueuedIncidents.has(inc.id) ? 'pending' : 'synced';
          return {
            ...inc,
            syncState: nextIncSync,
            timeline: [
              ...inc.timeline.map((t) =>
                t.syncState === 'pending' || t.syncState === 'failed' || t.syncState === 'syncing'
                  ? { ...t, syncState: 'synced' as const }
                  : t,
              ),
              {
                id: makeId('tl'),
                timestamp: now,
                actor: 'Mesh Sync Relay',
                actorOrgId: 'cc-01' as const,
                kind: 'sync' as const,
                message: 'Reconciled offline capsule update with coordination mesh.',
                syncState: 'synced' as const,
              },
            ],
          };
        });

        return {
          ...prev,
          isSyncing: false,
          lastSyncedAt: now,
          syncQueue: remainingQueue,
          incidents: updatedIncidents,
          activity: [
            {
              id: makeId('act'),
              timestamp: now,
              actor: actor.shortName,
              category: 'sync' as const,
              message: `Synchronised ${candidateIds.size} queued operation${candidateIds.size === 1 ? '' : 's'} with coordination mesh.`,
            },
            ...prev.activity,
          ].slice(0, 80),
        };
      });

      pushToast({
        kind: 'success',
        title: 'Synchronisation complete',
        description: `${candidateIds.size} operation${candidateIds.size === 1 ? '' : 's'} reconciled and verified.`,
      });
    },
    [pushToast, state.isOffline, state.simulateSyncFailure, state.syncQueue],
  );

  const syncNow = useCallback(async () => {
    await executeSync();
  }, [executeSync]);

  const retrySyncItem = useCallback(
    async (queueId: string) => {
      await executeSync([queueId]);
    },
    [executeSync],
  );

  const discardQueueItem = useCallback(
    (queueId: string) => {
      setState((prev) => {
        const target = prev.syncQueue.find((q) => q.id === queueId);
        if (!target) return prev;
        const remaining = prev.syncQueue.filter((q) => q.id !== queueId);
        const stillQueuedForInc = target.incidentId
          ? remaining.some((q) => q.incidentId === target.incidentId)
          : false;
        return {
          ...prev,
          syncQueue: remaining,
          incidents: prev.incidents.map((inc) =>
            inc.id === target.incidentId && !stillQueuedForInc && inc.syncState !== 'synced'
              ? { ...inc, syncState: 'synced' }
              : inc,
          ),
          activity: [
            {
              id: makeId('act'),
              timestamp: new Date().toISOString(),
              actor: getOrgById(ORGANISATIONS, prev.activeActor).shortName,
              category: 'sync' as const,
              message: `Removed outbox item: ${target.label}.`,
              incidentId: target.incidentId,
            },
            ...prev.activity,
          ].slice(0, 80),
        };
      });
      pushToast({
        kind: 'info',
        title: 'Outbox item removed',
        description: 'Local capsule remains archived in your workspace.',
      });
    },
    [pushToast],
  );

  const submitSuspiciousEvent = useCallback(
    async (draft: NewEventDraft): Promise<IncidentCapsule> => {
      const now = new Date().toISOString();
      const originOrg = getOrgById(ORGANISATIONS, draft.originOrgId);
      const component = state.components.find((c) => c.id === draft.componentId) ?? state.components[0];
      const newId = nextIncidentId(state.incidents);
      const isOffline = state.isOffline;
      const syncState: SyncState = isOffline ? 'pending' : 'synced';

      const extraSecrets = [
        { value: draft.affectedAssetInternal, token: '[REDACTED-ASSET]' },
        { value: draft.internalHostIp, token: '[REDACTED-IP]' },
        { value: draft.operatorBadge, token: '[REDACTED-OPERATOR]' },
        { value: draft.facilityBay, token: '[REDACTED-FACILITY]' },
      ];

      const titleRedaction = redactFreeText(draft.title, extraSecrets);
      const summaryRedaction = redactFreeText(draft.summary, extraSecrets);
      const noteRedaction = redactFreeText(draft.indicatorNote, extraSecrets);
      const totalInlineReplacements =
        titleRedaction.replacements + summaryRedaction.replacements + noteRedaction.replacements;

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
      const safeTitle = titleRedaction.sanitized.trim();
      const safeSummary = summaryRedaction.sanitized.trim();
      const safeIndicatorNote =
        noteRedaction.sanitized.trim() || 'Reported during defensive integrity check.';

      const canonical = canonicalCapsulePayload({
        id: newId,
        title: safeTitle,
        componentId: component.id,
        severity: draft.severity,
        tlp: 'TLP:AMBER',
        affectedAssetAlias: draft.affectedAssetAlias.trim() || 'Protected Subsystem Class [REDACTED]',
        reporterAlias,
        detectedAt: now,
        summary: safeSummary,
        redactionManifestHash: manifestHash,
        indicatorValues: [draft.indicatorValue.trim()],
      });

      let keyRecord = state.keys[draft.originOrgId];
      let privKey = privateKeysRef.current[draft.originOrgId];
      if (!keyRecord || (keyRecord.mode === 'webcrypto-ecdsa-p256' && !privKey)) {
        const generated = await generateSupplierKey(draft.originOrgId);
        keyRecord = generated.record;
        privKey = generated.privateKey;
        if (privKey) privateKeysRef.current[draft.originOrgId] = privKey;
      }

      const signature = await signCanonicalPayload(
        canonical,
        keyRecord,
        privKey,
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
        title: safeTitle,
        summary: safeSummary,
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
          redactedFieldCount: redactedFields.length + totalInlineReplacements,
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
            note: safeIndicatorNote,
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
            message: `${redactedFields.length + totalInlineReplacements} sensitive fields/tokens scrubbed (${totalInlineReplacements} inline token${totalInlineReplacements === 1 ? '' : 's'}).`,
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
                  message: 'Node is offline — capsule persisted locally and queued (pending) for mesh sync.',
                  syncState: 'pending' as const,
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
            status: 'pending',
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
        keys: { ...prev.keys, [draft.originOrgId]: keyRecord },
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
            }${isOffline ? ' (pending offline sync)' : ''}.`,
            incidentId: newId,
            componentId: component.id,
          },
          ...prev.activity,
        ].slice(0, 80),
      }));

      pushToast({
        kind: isOffline ? 'warning' : 'success',
        title: isOffline ? `Capsule ${newId} queued offline` : `Capsule ${newId} created & synced`,
        description:
          partnerWarnings.length > 0
            ? `Redacted, signed, and alerted ${partnerNames}.`
            : 'Redacted and signed. No other supplier shares this component.',
      });

      return newCapsule;
    },
    [pushToast, state.components, state.incidents, state.isOffline, state.keys],
  );

  const updateIncidentStatus = useCallback(
    (incidentId: string, status: IncidentStatus) => {
      const target = state.incidents.find((i) => i.id === incidentId);
      if (!target || target.status === status) return;
      setState((prev) => {
        const now = new Date().toISOString();
        const actor = getOrgById(ORGANISATIONS, prev.activeActor);
        const syncState: SyncState = prev.isOffline ? 'pending' : 'synced';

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
              status: 'pending',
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
                  syncState: prev.isOffline ? 'pending' : inc.syncState,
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
              message: `Moved ${incidentId} to ${status.toUpperCase()}${prev.isOffline ? ' (pending offline sync)' : ''}.`,
              incidentId,
            },
            ...prev.activity,
          ].slice(0, 80),
        };
      });
      pushToast({
        kind: 'info',
        title: `${incidentId} → ${status.toUpperCase()}`,
        description: state.isOffline ? 'Change saved locally in sync outbox.' : 'Status synced to mesh.',
      });
    },
    [pushToast, state.incidents, state.isOffline],
  );

  const acknowledgeWarning = useCallback(
    (incidentId: string, supplierId: SupplierId) => {
      const org = getOrgById(ORGANISATIONS, supplierId);
      setState((prev) => {
        const now = new Date().toISOString();
        const syncState: SyncState = prev.isOffline ? 'pending' : 'synced';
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
              status: 'pending',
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
              message: `Acknowledged warning for ${incidentId}${prev.isOffline ? ' (pending offline sync)' : ''}.`,
              incidentId,
              componentId: target.componentId,
            },
            ...prev.activity,
          ].slice(0, 80),
        };
      });
      pushToast({
        kind: 'success',
        title: `${org.shortName} warning acknowledged`,
        description: state.isOffline
          ? 'Acknowledgement queued offline for delivery.'
          : 'Recorded in capsule timeline.',
      });
    },
    [pushToast, state.isOffline],
  );

  const togglePlaybookStep = useCallback(
    (incidentId: string, stepId: string) => {
      const target = state.incidents.find((i) => i.id === incidentId);
      const step = target?.playbook.find((s) => s.id === stepId);
      if (!target || !step) return;
      const nextDone = !step.completed;

      setState((prev) => {
        const now = new Date().toISOString();
        const actor = getOrgById(ORGANISATIONS, prev.activeActor);
        const syncState: SyncState = prev.isOffline ? 'pending' : 'synced';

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
              status: 'pending',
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
          ].slice(0, 80),
        };
      });

      pushToast({
        kind: nextDone ? 'success' : 'info',
        title: nextDone ? 'Playbook step completed' : 'Playbook step reopened',
        description: step.title,
      });
    },
    [pushToast, state.incidents],
  );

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

  const recordExportAudit = useCallback(
    (incidentId: string, format: 'JSON' | 'Markdown' | 'Print', clean = true) => {
      setState((prev) => {
        const now = new Date().toISOString();
        const actor = getOrgById(ORGANISATIONS, prev.activeActor);
        const syncState: SyncState = prev.isOffline ? 'pending' : 'synced';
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
          ].slice(0, 80),
        };
      });

      pushToast({
        kind: clean ? 'success' : 'warning',
        title: `${format} summary exported`,
        description: clean
          ? `Zero sensitive-field leakage verified for ${incidentId}.`
          : `Export generated — review redaction warnings on ${incidentId}.`,
      });
    },
    [pushToast],
  );

  const dismissBanner = useCallback(() => {
    setState((prev) => ({ ...prev, bannerDismissed: true }));
  }, []);

  const resetDemo = useCallback(async () => {
    const fresh = buildInitialState();
    const supplierIds: SupplierId[] = ['sup-a', 'sup-b', 'sup-c'];
    const keys: Record<SupplierId, SupplierKeyRecord> = { ...fresh.keys };
    for (const id of supplierIds) {
      const generated = await generateSupplierKey(id);
      keys[id] = generated.record;
      if (generated.privateKey) privateKeysRef.current[id] = generated.privateKey;
    }
    const signedIncidents = await Promise.all(
      INITIAL_INCIDENTS.map(async (inc) => {
        const org = getOrgById(ORGANISATIONS, inc.originOrgId);
        const signature = await signCanonicalPayload(
          canonicalFromIncident(inc),
          keys[inc.originOrgId],
          privateKeysRef.current[inc.originOrgId],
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
      // Ignore storage quota errors
    }
    pushToast({
      kind: 'success',
      title: 'Demo dataset restored',
      description: 'Seeded suppliers, 7 components, 4 capsules, and sync states reset cleanly.',
    });
  }, [pushToast]);

  const value = useMemo<RakshaMeshContextValue>(
    () => ({
      state,
      orgs: ORGANISATIONS,
      toasts,
      pushToast,
      dismissToast,
      setActiveActor,
      setActiveScreen,
      openIncident,
      openComponent,
      openPlaybookForIncident,
      toggleOffline,
      toggleSimulateSyncFailure,
      syncNow,
      retrySyncItem,
      discardQueueItem,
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
      toasts,
      pushToast,
      dismissToast,
      setActiveActor,
      setActiveScreen,
      openIncident,
      openComponent,
      openPlaybookForIncident,
      toggleOffline,
      toggleSimulateSyncFailure,
      syncNow,
      retrySyncItem,
      discardQueueItem,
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
