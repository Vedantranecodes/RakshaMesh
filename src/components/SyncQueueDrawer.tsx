import React from 'react';
import {
  CloudOff,
  CheckCircle2,
  RefreshCw,
  X,
  Clock,
  ShieldCheck,
  Radio,
} from 'lucide-react';
import { useRakshaMesh } from '../state/store';
import { formatRelativeTime, formatUtcTime, getOrgById } from '../utils/risk';
import { makeShortDigest } from '../utils/crypto';

interface SyncQueueDrawerProps {
  open: boolean;
  onClose: () => void;
}

export const SyncQueueDrawer: React.FC<SyncQueueDrawerProps> = ({ open, onClose }) => {
  const { state, orgs, toggleOffline, syncNow, openIncident } = useRakshaMesh();

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-[2px] no-print"
      role="dialog"
      aria-modal="true"
      aria-label="Offline Sync Queue"
      onClick={onClose}
    >
      <div
        className="flex h-full w-full max-w-md flex-col border-l border-[#2a3f57] bg-[#0f1722] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[#24364a] px-5 py-4">
          <div className="flex items-center gap-2.5">
            {state.isOffline ? (
              <CloudOff className="h-5 w-5 text-amber-400" />
            ) : (
              <Radio className="h-5 w-5 text-teal-400" />
            )}
            <div>
              <h2 className="text-sm font-semibold text-[#f1f5f9]">Offline Sync Queue</h2>
              <p className="text-xs text-[#9fb0c3]">Local-first store · {state.syncQueue.length} pending</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1.5 text-[#9fb0c3] hover:bg-[#1c2b3d] hover:text-white"
            aria-label="Close sync queue"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 overflow-y-auto p-5">
          {/* Status box */}
          <div
            className={`rounded-lg border p-4 ${
              state.isOffline
                ? 'border-amber-500/40 bg-amber-500/10'
                : 'border-teal-500/35 bg-teal-500/8'
            }`}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-xs font-semibold uppercase tracking-wider text-[#e6edf3]">
                  {state.isOffline ? 'Air-Gapped / Offline Mode Active' : 'Mesh Transport Online'}
                </div>
                <p className="mt-1 text-xs leading-relaxed text-[#cbd5e1]">
                  {state.isOffline
                    ? 'New capsules, status changes, acknowledgements, and playbook steps are signed and saved locally in the queue until connectivity returns.'
                    : 'All signed capsules and playbook audit entries sync immediately with the coordination centre relay.'}
                </p>
              </div>
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-3 text-xs text-[#cbd5e1]">
              <span className="inline-flex items-center gap-1.5 font-mono">
                <Clock className="h-3.5 w-3.5" />
                Last sync: {formatRelativeTime(state.lastSyncedAt)}
              </span>
              <span className="font-mono text-[11px] text-[#9fb0c3]">
                {formatUtcTime(state.lastSyncedAt)}
              </span>
            </div>

            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={toggleOffline}
                className={`rounded-md border px-3 py-1.5 text-xs font-semibold transition ${
                  state.isOffline
                    ? 'border-teal-500/50 bg-teal-500/20 text-teal-100 hover:bg-teal-500/30'
                    : 'border-amber-500/50 bg-amber-500/15 text-amber-100 hover:bg-amber-500/25'
                }`}
              >
                {state.isOffline ? 'Reconnect Mesh Link' : 'Simulate Offline Mode'}
              </button>
              <button
                type="button"
                disabled={state.isOffline || state.isSyncing}
                onClick={() => void syncNow()}
                className="inline-flex items-center gap-1.5 rounded-md border border-sky-500/40 bg-sky-500/15 px-3 py-1.5 text-xs font-semibold text-sky-100 transition hover:bg-sky-500/25 disabled:cursor-not-allowed disabled:opacity-45"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${state.isSyncing ? 'animate-spin' : ''}`} />
                {state.isSyncing ? 'Reconciling…' : 'Sync Queue Now'}
              </button>
            </div>
          </div>

          {/* Pending queue list */}
          <div>
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[#9fb0c3]">
                Queued Outbox ({state.syncQueue.length})
              </h3>
              <span className="inline-flex items-center gap-1 text-[11px] text-teal-300">
                <ShieldCheck className="h-3.5 w-3.5" />
                Signed locally
              </span>
            </div>

            {state.syncQueue.length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-[#2c4057] bg-[#111a26] px-4 py-8 text-center">
                <CheckCircle2 className="h-7 w-7 text-teal-400" />
                <div className="mt-2 text-sm font-medium text-[#e6edf3]">Queue is clear</div>
                <p className="mt-1 max-w-xs text-xs text-[#9fb0c3]">
                  Toggle offline mode and submit an incident or update a playbook step to watch local-first queueing in action.
                </p>
              </div>
            ) : (
              <ul className="space-y-2">
                {state.syncQueue.map((item) => {
                  const org = getOrgById(orgs, item.originOrgId);
                  return (
                    <li
                      key={item.id}
                      className="rounded-lg border border-amber-500/30 bg-[#141f2d] p-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-amber-200">
                          {item.kind.replace('_', ' ')}
                        </span>
                        <span className="font-mono text-[10px] text-[#9fb0c3]">
                          {formatRelativeTime(item.createdAt)}
                        </span>
                      </div>
                      <p className="mt-1.5 text-xs font-medium text-[#e6edf3]">{item.label}</p>
                      <div className="mt-2 flex items-center justify-between text-[11px] text-[#9fb0c3]">
                        <span>Origin: {org.shortName}</span>
                        <span className="font-mono">sha256:{makeShortDigest(item.payloadHash, 8, 4)}</span>
                      </div>
                      {item.incidentId && (
                        <button
                          type="button"
                          onClick={() => {
                            openIncident(item.incidentId!);
                            onClose();
                          }}
                          className="mt-2 text-[11px] font-semibold text-teal-300 hover:text-teal-200"
                        >
                          Open capsule {item.incidentId} →
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <div className="rounded-lg border border-[#24364a] bg-[#0c141e] p-3 text-[11px] leading-relaxed text-[#9fb0c3]">
            <strong className="text-[#e6edf3]">Persistence:</strong> State is stored locally inside browser{' '}
            <code className="rounded bg-[#1a283a] px-1 py-0.5 font-mono text-teal-200">localStorage</code>{' '}
            with zero external API calls, so the prototype remains fully functional when disconnected.
          </div>
        </div>
      </div>
    </div>
  );
};
