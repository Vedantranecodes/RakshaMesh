import React, { useEffect } from 'react';
import {
  AlertOctagon,
  CheckCircle2,
  Clock,
  CloudOff,
  Radio,
  RefreshCw,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { useRakshaMesh } from '../state/store';
import { makeShortDigest } from '../utils/crypto';
import { formatRelativeTime, formatUtcTime, getOrgById } from '../utils/risk';

interface SyncQueueDrawerProps {
  open: boolean;
  onClose: () => void;
}

export const SyncQueueDrawer: React.FC<SyncQueueDrawerProps> = ({ open, onClose }) => {
  const {
    state,
    orgs,
    toggleOffline,
    toggleSimulateSyncFailure,
    syncNow,
    retrySyncItem,
    discardQueueItem,
    openIncident,
  } = useRakshaMesh();

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const pendingCount = state.syncQueue.filter((q) => q.status === 'pending' || q.status === 'syncing').length;
  const failedCount = state.syncQueue.filter((q) => q.status === 'failed').length;
  const syncedCapsulesCount = state.incidents.filter((i) => i.syncState === 'synced').length;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/65 backdrop-blur-[2px] no-print"
      role="dialog"
      aria-modal="true"
      aria-label="Offline Sync Queue"
      onClick={onClose}
    >
      <div
        className="flex h-full w-full max-w-md flex-col border-l border-[#2f4763] bg-[#0f1722] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[#24364a] px-5 py-4">
          <div className="flex items-center gap-2.5">
            {state.isOffline ? (
              <CloudOff className="h-5 w-5 text-amber-300" />
            ) : failedCount > 0 ? (
              <AlertOctagon className="h-5 w-5 text-red-400" />
            ) : (
              <Radio className="h-5 w-5 text-teal-400" />
            )}
            <div>
              <h2 className="text-sm font-semibold text-[#f1f5f9]">Offline Sync Queue</h2>
              <p className="text-xs text-[#a3b7cc]">
                {pendingCount} pending · {failedCount} failed · {syncedCapsulesCount} synced
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1.5 text-[#a3b7cc] hover:bg-[#1c2b3d] hover:text-white"
            aria-label="Close sync queue"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 overflow-y-auto p-5">
          {/* Status Summary Counters */}
          <div className="grid grid-cols-3 gap-2">
            <div className="rounded-lg border border-amber-400/35 bg-amber-500/10 p-2.5 text-center">
              <div className="font-mono text-xl font-bold text-amber-100">{pendingCount}</div>
              <div className="text-[10px] font-semibold uppercase tracking-wider text-amber-200">
                Pending
              </div>
            </div>
            <div className="rounded-lg border border-red-400/40 bg-red-500/12 p-2.5 text-center">
              <div className="font-mono text-xl font-bold text-red-100">{failedCount}</div>
              <div className="text-[10px] font-semibold uppercase tracking-wider text-red-200">
                Failed
              </div>
            </div>
            <div className="rounded-lg border border-teal-400/35 bg-teal-500/10 p-2.5 text-center">
              <div className="font-mono text-xl font-bold text-teal-100">{syncedCapsulesCount}</div>
              <div className="text-[10px] font-semibold uppercase tracking-wider text-teal-200">
                Synced
              </div>
            </div>
          </div>

          {/* Transport Controls */}
          <div
            className={`rounded-lg border p-4 ${
              state.isOffline
                ? 'border-amber-400/45 bg-amber-500/10'
                : 'border-teal-400/35 bg-teal-500/8'
            }`}
          >
            <div className="text-xs font-semibold uppercase tracking-wider text-[#f1f5f9]">
              {state.isOffline ? 'Air-Gapped / Offline Mode Active' : 'Mesh Transport Online'}
            </div>
            <p className="mt-1 text-xs leading-relaxed text-[#cbd5e1]">
              {state.isOffline
                ? 'New capsules, status updates, partner acknowledgements, and playbook steps are signed locally and held safely in the outbox.'
                : 'Pending and failed operations can be reconciled now. Toggle simulated outage below to demonstrate failure recovery.'}
            </p>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-3 text-xs text-[#cbd5e1]">
              <span className="inline-flex items-center gap-1.5 font-mono">
                <Clock className="h-3.5 w-3.5" />
                Last sync: {formatRelativeTime(state.lastSyncedAt)}
              </span>
              <span className="font-mono text-[11px] text-[#a3b7cc]">
                {formatUtcTime(state.lastSyncedAt)}
              </span>
            </div>

            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={toggleOffline}
                className={`rounded-md border px-3 py-1.5 text-xs font-semibold transition ${
                  state.isOffline
                    ? 'border-teal-400/50 bg-teal-500/20 text-teal-100 hover:bg-teal-500/30'
                    : 'border-amber-400/50 bg-amber-500/15 text-amber-100 hover:bg-amber-500/25'
                }`}
              >
                {state.isOffline ? 'Reconnect Mesh Link' : 'Simulate Offline Mode'}
              </button>
              <button
                type="button"
                disabled={state.isOffline || state.isSyncing || state.syncQueue.length === 0}
                onClick={() => void syncNow()}
                className="inline-flex items-center gap-1.5 rounded-md border border-sky-400/45 bg-sky-500/20 px-3 py-1.5 text-xs font-semibold text-sky-100 transition hover:bg-sky-500/30 disabled:cursor-not-allowed disabled:opacity-45"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${state.isSyncing ? 'animate-spin' : ''}`} />
                {state.isSyncing
                  ? 'Reconciling…'
                  : failedCount > 0 && pendingCount === 0
                    ? 'Retry Failed'
                    : 'Sync Queue Now'}
              </button>
            </div>

            <label className="mt-3 flex cursor-pointer items-center gap-2 rounded-md border border-[#2c4057] bg-[#0b131d]/75 px-3 py-2 text-xs text-[#dbe6f2]">
              <input
                type="checkbox"
                checked={state.simulateSyncFailure}
                onChange={toggleSimulateSyncFailure}
                className="h-3.5 w-3.5 rounded accent-red-500"
              />
              <span>Simulate relay outage (HTTP 503) on next sync</span>
            </label>
          </div>

          {/* Pending & Failed Outbox */}
          <div>
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[#a3b7cc]">
                Outbox Items ({state.syncQueue.length})
              </h3>
              <span className="inline-flex items-center gap-1 text-[11px] text-teal-200">
                <ShieldCheck className="h-3.5 w-3.5" />
                Signed locally
              </span>
            </div>

            {state.syncQueue.length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-[#2f455e] bg-[#111a26] px-4 py-8 text-center">
                <CheckCircle2 className="h-7 w-7 text-teal-400" />
                <div className="mt-2 text-sm font-semibold text-[#f1f5f9]">
                  All capsules synchronised
                </div>
                <p className="mt-1 max-w-xs text-xs text-[#a3b7cc]">
                  Toggle offline mode or simulate a relay outage and perform an action to inspect pending and failed states.
                </p>
              </div>
            ) : (
              <ul className="space-y-2.5">
                {state.syncQueue.map((item) => {
                  const org = getOrgById(orgs, item.originOrgId);
                  const isFailed = item.status === 'failed';
                  const isItemSyncing = item.status === 'syncing';
                  return (
                    <li
                      key={item.id}
                      className={`rounded-lg border p-3.5 ${
                        isFailed
                          ? 'border-red-400/45 bg-red-500/10'
                          : isItemSyncing
                            ? 'border-sky-400/45 bg-sky-500/10'
                            : 'border-amber-400/35 bg-[#141f2d]'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                              isFailed
                                ? 'bg-red-500/25 text-red-100'
                                : isItemSyncing
                                  ? 'bg-sky-500/25 text-sky-100'
                                  : 'bg-amber-500/20 text-amber-100'
                            }`}
                          >
                            {isFailed ? 'Failed' : isItemSyncing ? 'Syncing…' : 'Pending'}
                          </span>
                          <span className="text-[10px] uppercase tracking-wider text-[#a3b7cc]">
                            {item.kind.replace('_', ' ')}
                          </span>
                        </div>
                        <span className="font-mono text-[10px] text-[#a3b7cc]">
                          {formatRelativeTime(item.createdAt)}
                        </span>
                      </div>

                      <p className="mt-1.5 text-xs font-medium text-[#f1f5f9]">{item.label}</p>

                      {item.errorMessage && (
                        <p className="mt-1.5 rounded border border-red-400/30 bg-[#2a1216] px-2 py-1 text-[11px] text-red-100">
                          {item.errorMessage}
                        </p>
                      )}

                      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#a3b7cc]">
                        <span>
                          {org.shortName} · Retries: <strong className="font-mono text-[#e6edf3]">{item.retries}</strong>
                        </span>
                        <span className="font-mono">sha256:{makeShortDigest(item.payloadHash, 8, 4)}</span>
                      </div>

                      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-2">
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={state.isOffline || state.isSyncing}
                            onClick={() => void retrySyncItem(item.id)}
                            className="inline-flex items-center gap-1 rounded border border-sky-400/40 bg-sky-500/20 px-2 py-1 text-[11px] font-semibold text-sky-100 hover:bg-sky-500/30 disabled:cursor-not-allowed disabled:opacity-45"
                          >
                            <RefreshCw className="h-3 w-3" />
                            {isFailed ? 'Retry' : 'Sync'}
                          </button>
                          {item.incidentId && (
                            <button
                              type="button"
                              onClick={() => {
                                openIncident(item.incidentId!);
                                onClose();
                              }}
                              className="text-[11px] font-semibold text-teal-200 hover:text-white"
                            >
                              Open {item.incidentId} →
                            </button>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => discardQueueItem(item.id)}
                          className="inline-flex items-center gap-1 rounded p-1 text-[11px] text-[#a3b7cc] hover:bg-[#1e2d40] hover:text-red-200"
                          title="Remove from outbox"
                          aria-label={`Remove ${item.label} from outbox`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <div className="rounded-lg border border-[#24364a] bg-[#0c141e] p-3 text-[11px] leading-relaxed text-[#a3b7cc]">
            <strong className="text-[#f1f5f9]">Persistent Backend Store:</strong> Outbox items, incidents, and audit trails are stored in <code className="rounded bg-[#1a283a] px-1 py-0.5 font-mono text-teal-200">node:sqlite</code> (WAL mode). Raw originator fields stay encrypted at rest in the server&apos;s <strong className="text-[#f1f5f9]">AES-256-GCM</strong> enclave vault — zero raw fields or private keys are ever saved in browser <code className="rounded bg-[#1a283a] px-1 py-0.5 font-mono text-sky-200">localStorage</code>.
          </div>
        </div>
      </div>
    </div>
  );
};
