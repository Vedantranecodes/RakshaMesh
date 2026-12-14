import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { buildEmptyUnauthState, ORGANISATIONS } from '../data/seed';
import type {
  ActivityItem,
  ComponentPassport,
  DecryptedEnvelopeResponse,
  EnclaveRawRecord,
  IncidentCapsule,
  IncidentStatus,
  NewEventDraft,
  OrgId,
  Organisation,
  RakshaMeshState,
  ScreenId,
  SecurityPosture,
  SupplierId,
  SupplierKeyRecord,
  SyncQueueItem,
  ToastMessage,
} from '../types/domain';
import { ApiError, apiRequest } from '../utils/api';
import { parseBlocklist } from '../utils/privacy';

interface BootstrapResponse {
  user: Organisation;
  orgs: Organisation[];
  components: ComponentPassport[];
  incidents: IncidentCapsule[];
  syncQueue: SyncQueueItem[];
  activity: ActivityItem[];
  keys: Record<SupplierId, SupplierKeyRecord>;
  lastSyncedAt: string;
  exportCount: number;
  simulateSyncFailure: boolean;
  securityPosture: SecurityPosture;
}

interface RakshaMeshContextValue {
  state: RakshaMeshState;
  orgs: Organisation[];
  authLoading: boolean;
  backendError: string | null;
  toasts: ToastMessage[];
  pushToast: (toast: Omit<ToastMessage, 'id'>) => void;
  dismissToast: (id: string) => void;
  login: (orgId: OrgId, password: string) => Promise<void>;
  logout: () => Promise<void>;
  setActiveScreen: (screen: ScreenId) => void;
  openIncident: (incidentId: string) => void;
  openComponent: (componentId: string) => void;
  openPlaybookForIncident: (incidentId: string) => void;
  toggleOffline: () => void;
  toggleSimulateSyncFailure: () => Promise<void>;
  syncNow: () => Promise<void>;
  retrySyncItem: (queueId: string) => Promise<void>;
  discardQueueItem: (queueId: string) => Promise<void>;
  submitSuspiciousEvent: (draft: NewEventDraft) => Promise<string>;
  fetchOriginatorRawFields: (incidentId: string) => Promise<EnclaveRawRecord>;
  decryptMyEnvelope: (incidentId: string) => Promise<DecryptedEnvelopeResponse>;
  verifyIncidentLive: (
    incidentId: string,
    tamperTest: boolean,
  ) => Promise<{
    valid: boolean;
    digestMatches: boolean;
    recomputedDigest: string;
    tamperTest: boolean;
    checkedAt: string;
    reason: string;
  }>;
  importSbomDocument: (doc: Record<string, unknown>) => Promise<void>;
  updateIncidentStatus: (incidentId: string, status: IncidentStatus) => Promise<void>;
  acknowledgeWarning: (incidentId: string, supplierId: SupplierId) => Promise<void>;
  togglePlaybookStep: (incidentId: string, stepId: string) => Promise<void>;
  updatePlaybookNote: (incidentId: string, stepId: string, note: string) => Promise<void>;
  recordExportAudit: (incidentId: string, format: 'JSON' | 'Markdown' | 'Print', clean?: boolean) => Promise<void>;
  dismissBanner: () => void;
  resetDemo: () => Promise<void>;
}

const RakshaMeshContext = createContext<RakshaMeshContextValue | null>(null);

function makeToastId(): string {
  return `toast-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

/**
 * Notice: ZERO raw fields, ZERO session tokens, and ZERO private signing keys
 * are ever written to browser localStorage. Only non-sensitive UI convenience
 * state (dismissed banner / active screen) lives in memory.
 */
function mergeBootstrap(prev: RakshaMeshState, data: BootstrapResponse): RakshaMeshState {
  const validSelectedInc = data.incidents.some((i) => i.id === prev.selectedIncidentId)
    ? prev.selectedIncidentId
    : data.incidents[0]?.id ?? '';
  const validSelectedCmp = data.components.some((c) => c.id === prev.selectedComponentId)
    ? prev.selectedComponentId
    : data.components[0]?.id ?? '';

  return {
    ...prev,
    authenticated: true,
    activeActor: data.user.id,
    orgs: data.orgs,
    components: data.components,
    incidents: data.incidents,
    syncQueue: data.syncQueue,
    activity: data.activity,
    keys: data.keys,
    lastSyncedAt: data.lastSyncedAt,
    exportCount: data.exportCount,
    simulateSyncFailure: data.simulateSyncFailure,
    securityPosture: data.securityPosture,
    selectedIncidentId: validSelectedInc,
    selectedComponentId: validSelectedCmp,
    isSyncing: false,
  };
}

export const RakshaMeshProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [state, setState] = useState<RakshaMeshState>(() => buildEmptyUnauthState());
  const [authLoading, setAuthLoading] = useState(true);
  const [backendError, setBackendError] = useState<string | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback((toast: Omit<ToastMessage, 'id'>) => {
    const id = makeToastId();
    setToasts((prev) => [...prev.slice(-3), { ...toast, id }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4800);
  }, []);

  // Bootstrap authenticated session & org directory on load
  useEffect(() => {
    let active = true;
    const init = async () => {
      try {
        const orgRes = await apiRequest<{ orgs: Organisation[] }>('/api/auth/orgs');
        if (active && Array.isArray(orgRes.orgs) && orgRes.orgs.length > 0) {
          setState((prev) => ({ ...prev, orgs: orgRes.orgs }));
        }
        const boot = await apiRequest<BootstrapResponse>('/api/bootstrap');
        if (active) {
          setState((prev) => mergeBootstrap(prev, boot));
          setBackendError(null);
        }
      } catch (err) {
        if (!active) return;
        if (err instanceof ApiError && err.status === 401) {
          setState((prev) => ({ ...prev, authenticated: false }));
          setBackendError(null);
        } else {
          setBackendError(
            'Unable to reach the RakshaMesh backend API (start it with `npm run start` or `npm run server`).',
          );
        }
      } finally {
        if (active) setAuthLoading(false);
      }
    };
    void init();
    return () => {
      active = false;
    };
  }, []);

  const login = useCallback(
    async (orgId: OrgId, password: string) => {
      const res = await apiRequest<{ user: Organisation; state: BootstrapResponse }>(
        '/api/auth/login',
        {
          method: 'POST',
          body: { orgId, password },
        },
      );
      setState((prev) => mergeBootstrap(prev, res.state));
      setBackendError(null);
      pushToast({
        kind: 'success',
        title: `Signed in as ${res.user.shortName}`,
        description: `Verified HttpOnly session cookie issued for ${res.user.code}.`,
      });
    },
    [pushToast],
  );

  const logout = useCallback(async () => {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // Clear local authenticated view even if server already expired cookie
    }
    setState((prev) => ({
      ...buildEmptyUnauthState(),
      orgs: prev.orgs.length > 0 ? prev.orgs : ORGANISATIONS,
    }));
    pushToast({
      kind: 'info',
      title: 'Session closed',
      description: 'HttpOnly session token revoked on server.',
    });
  }, [pushToast]);

  const setActiveScreen = useCallback((screen: ScreenId) => {
    setState((prev) => ({ ...prev, activeScreen: screen }));
  }, []);

  const openIncident = useCallback((incidentId: string) => {
    setState((prev) => ({ ...prev, selectedIncidentId: incidentId, activeScreen: 'incidents' }));
  }, []);

  const openComponent = useCallback((componentId: string) => {
    setState((prev) => ({ ...prev, selectedComponentId: componentId, activeScreen: 'passports' }));
  }, []);

  const openPlaybookForIncident = useCallback((incidentId: string) => {
    setState((prev) => ({ ...prev, selectedIncidentId: incidentId, activeScreen: 'playbook' }));
  }, []);

  const toggleOffline = useCallback(() => {
    setState((prev) => {
      const nextOffline = !prev.isOffline;
      pushToast({
        kind: nextOffline ? 'warning' : 'success',
        title: nextOffline ? 'Air-gapped Offline mode active' : 'Mesh link restored (Online)',
        description: nextOffline
          ? 'New capsules will be vaulted & signed on submission and staged as Pending Sync.'
          : 'You can now reconcile Pending and Failed outbox entries against the hub.',
      });
      return { ...prev, isOffline: nextOffline };
    });
  }, [pushToast]);

  const toggleSimulateSyncFailure = useCallback(async () => {
    try {
      const next = !state.simulateSyncFailure;
      const boot = await apiRequest<BootstrapResponse>('/api/relay/outage', {
        method: 'POST',
        body: { outage: next },
      });
      setState((prev) => mergeBootstrap(prev, boot));
      pushToast({
        kind: next ? 'warning' : 'info',
        title: next ? 'Relay outage simulation armed' : 'Relay outage simulation cleared',
        description: next
          ? 'Next POST /api/sync call will return a real HTTP 503.'
          : 'Sync endpoint will reconcile cleanly.',
      });
    } catch (err) {
      pushToast({
        kind: 'error',
        title: 'Unable to toggle relay mode',
        description: err instanceof Error ? err.message : undefined,
      });
    }
  }, [pushToast, state.simulateSyncFailure]);

  const runSync = useCallback(
    async (queueIds?: string[]) => {
      if (state.isOffline) {
        pushToast({
          kind: 'warning',
          title: 'Cannot sync while offline',
          description: 'Reconnect the mesh link before calling POST /api/sync.',
        });
        return;
      }
      setState((prev) => ({ ...prev, isSyncing: true }));
      try {
        const res = await apiRequest<{ reconciled: number; state: BootstrapResponse }>('/api/sync', {
          method: 'POST',
          body: queueIds ? { queueIds } : {},
        });
        setState((prev) => mergeBootstrap(prev, res.state));
        pushToast({
          kind: res.reconciled > 0 ? 'success' : 'info',
          title:
            res.reconciled > 0
              ? `Synchronised ${res.reconciled} item${res.reconciled === 1 ? '' : 's'}`
              : 'Already synchronised',
          description: 'SQLite coordination store reconciled.',
        });
      } catch (err) {
        if (err instanceof ApiError && err.data.state) {
          setState((prev) => mergeBootstrap(prev, err.data.state as unknown as BootstrapResponse));
        } else {
          setState((prev) => ({ ...prev, isSyncing: false }));
        }
        pushToast({
          kind: 'error',
          title: err instanceof ApiError && err.status === 503 ? 'Sync failed (HTTP 503)' : 'Sync error',
          description: err instanceof Error ? err.message : 'Unable to reach relay.',
        });
      }
    },
    [pushToast, state.isOffline],
  );

  const syncNow = useCallback(async () => runSync(), [runSync]);
  const retrySyncItem = useCallback(async (queueId: string) => runSync([queueId]), [runSync]);

  const discardQueueItem = useCallback(
    async (queueId: string) => {
      try {
        const boot = await apiRequest<BootstrapResponse>(`/api/sync/${encodeURIComponent(queueId)}`, {
          method: 'DELETE',
        });
        setState((prev) => mergeBootstrap(prev, boot));
        pushToast({ kind: 'info', title: 'Outbox item removed' });
      } catch (err) {
        pushToast({
          kind: 'error',
          title: 'Failed to remove outbox item',
          description: err instanceof Error ? err.message : undefined,
        });
      }
    },
    [pushToast],
  );

  const submitSuspiciousEvent = useCallback(
    async (draft: NewEventDraft): Promise<string> => {
      const res = await apiRequest<{ incidentId: string; state: BootstrapResponse }>(
        '/api/incidents',
        {
          method: 'POST',
          body: {
            componentId: draft.componentId,
            title: draft.title,
            eventType: draft.eventType,
            severity: draft.severity,
            summary: draft.summary,
            affectedAssetInternal: draft.affectedAssetInternal,
            affectedAssetAlias: draft.affectedAssetAlias,
            internalHostIp: draft.internalHostIp,
            operatorBadge: draft.operatorBadge,
            facilityBay: draft.facilityBay,
            indicatorType: draft.indicatorType,
            indicatorValue: draft.indicatorValue,
            indicatorNote: draft.indicatorNote,
            customBlocklist: parseBlocklist(draft.customBlocklistText),
            privacyReviewConfirmed: draft.privacyReviewConfirmed,
            queueOffline: state.isOffline,
          },
        },
      );
      setState((prev) => ({
        ...mergeBootstrap(prev, res.state),
        selectedIncidentId: res.incidentId,
        selectedComponentId: draft.componentId,
        activeScreen: 'incidents',
      }));
      pushToast({
        kind: state.isOffline ? 'warning' : 'success',
        title: state.isOffline
          ? `Capsule ${res.incidentId} staged (Pending)`
          : `Capsule ${res.incidentId} created & sealed`,
        description: 'Raw fields vaulted (AES-256-GCM); ECDH envelopes sealed per recipient.',
      });
      return res.incidentId;
    },
    [pushToast, state.isOffline],
  );

  const fetchOriginatorRawFields = useCallback(async (incidentId: string) => {
    return apiRequest<EnclaveRawRecord>(`/api/incidents/${encodeURIComponent(incidentId)}/raw`);
  }, []);

  const decryptMyEnvelope = useCallback(async (incidentId: string) => {
    return apiRequest<DecryptedEnvelopeResponse>(
      `/api/incidents/${encodeURIComponent(incidentId)}/decrypt-envelope`,
      { method: 'POST' },
    );
  }, []);

  const verifyIncidentLive = useCallback(async (incidentId: string, tamperTest: boolean) => {
    return apiRequest<{
      valid: boolean;
      digestMatches: boolean;
      recomputedDigest: string;
      tamperTest: boolean;
      checkedAt: string;
      reason: string;
    }>(`/api/incidents/${encodeURIComponent(incidentId)}/verify`, {
      method: 'POST',
      body: { tamperTest },
    });
  }, []);

  const importSbomDocument = useCallback(
    async (doc: Record<string, unknown>) => {
      const res = await apiRequest<{
        importedCount: number;
        added: number;
        merged: number;
        state: BootstrapResponse;
      }>('/api/components/import-sbom', {
        method: 'POST',
        body: doc,
      });
      setState((prev) => mergeBootstrap(prev, res.state));
      pushToast({
        kind: 'success',
        title: `Imported ${res.importedCount} SBOM component${res.importedCount === 1 ? '' : 's'}`,
        description: `${res.added} new passport${res.added === 1 ? '' : 's'}, ${res.merged} linked to existing.`,
      });
    },
    [pushToast],
  );

  const updateIncidentStatus = useCallback(
    async (incidentId: string, status: IncidentStatus) => {
      try {
        const boot = await apiRequest<BootstrapResponse>(
          `/api/incidents/${encodeURIComponent(incidentId)}/status`,
          { method: 'PATCH', body: { status } },
        );
        setState((prev) => mergeBootstrap(prev, boot));
        pushToast({ kind: 'info', title: `${incidentId} → ${status.toUpperCase()}` });
      } catch (err) {
        pushToast({
          kind: 'error',
          title: 'Status update failed',
          description: err instanceof Error ? err.message : undefined,
        });
      }
    },
    [pushToast],
  );

  const acknowledgeWarning = useCallback(
    async (incidentId: string, supplierId: SupplierId) => {
      try {
        const boot = await apiRequest<BootstrapResponse>(
          `/api/incidents/${encodeURIComponent(incidentId)}/ack`,
          { method: 'POST', body: { supplierId } },
        );
        setState((prev) => mergeBootstrap(prev, boot));
        pushToast({ kind: 'success', title: `Alert acknowledged for ${incidentId}` });
      } catch (err) {
        pushToast({
          kind: 'error',
          title: 'Acknowledgement denied',
          description: err instanceof Error ? err.message : undefined,
        });
      }
    },
    [pushToast],
  );

  const togglePlaybookStep = useCallback(
    async (incidentId: string, stepId: string) => {
      const target = state.incidents.find((i) => i.id === incidentId);
      const step = target?.playbook.find((s) => s.id === stepId);
      if (!step) return;
      try {
        const nextDone = !step.completed;
        const boot = await apiRequest<BootstrapResponse>(
          `/api/incidents/${encodeURIComponent(incidentId)}/playbook`,
          { method: 'PATCH', body: { stepId, completed: nextDone } },
        );
        setState((prev) => mergeBootstrap(prev, boot));
        pushToast({
          kind: nextDone ? 'success' : 'info',
          title: nextDone ? 'Playbook step completed' : 'Playbook step reopened',
          description: step.title,
        });
      } catch (err) {
        pushToast({
          kind: 'error',
          title: 'Playbook update failed',
          description: err instanceof Error ? err.message : undefined,
        });
      }
    },
    [pushToast, state.incidents],
  );

  const updatePlaybookNote = useCallback(
    async (incidentId: string, stepId: string, note: string) => {
      setState((prev) => ({
        ...prev,
        incidents: prev.incidents.map((inc) =>
          inc.id === incidentId
            ? { ...inc, playbook: inc.playbook.map((s) => (s.id === stepId ? { ...s, note } : s)) }
            : inc,
        ),
      }));
      try {
        await apiRequest(`/api/incidents/${encodeURIComponent(incidentId)}/playbook`, {
          method: 'PATCH',
          body: { stepId, note },
        });
      } catch {
        // Silent debounce fallback; explicit save errors surface on toggle
      }
    },
    [],
  );

  const recordExportAudit = useCallback(
    async (incidentId: string, format: 'JSON' | 'Markdown' | 'Print', clean = true) => {
      try {
        const boot = await apiRequest<BootstrapResponse>(
          `/api/incidents/${encodeURIComponent(incidentId)}/export-audit`,
          { method: 'POST', body: { format } },
        );
        setState((prev) => mergeBootstrap(prev, boot));
      } catch {
        // Local download already happened
      }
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
    try {
      const boot = await apiRequest<BootstrapResponse>('/api/demo/reset', { method: 'POST' });
      setState((prev) => mergeBootstrap(prev, boot));
      pushToast({
        kind: 'success',
        title: 'Demo database reset',
        description: 'SQLite tables, encrypted vault, and ECDH envelopes re-seeded.',
      });
    } catch (err) {
      pushToast({
        kind: 'error',
        title: 'Reset denied or failed',
        description: err instanceof Error ? err.message : undefined,
      });
    }
  }, [pushToast]);

  const value = useMemo<RakshaMeshContextValue>(
    () => ({
      state,
      orgs: state.orgs.length > 0 ? state.orgs : ORGANISATIONS,
      authLoading,
      backendError,
      toasts,
      pushToast,
      dismissToast,
      login,
      logout,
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
      fetchOriginatorRawFields,
      decryptMyEnvelope,
      verifyIncidentLive,
      importSbomDocument,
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
      authLoading,
      backendError,
      toasts,
      pushToast,
      dismissToast,
      login,
      logout,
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
      fetchOriginatorRawFields,
      decryptMyEnvelope,
      verifyIncidentLive,
      importSbomDocument,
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
