import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Download,
  Eye,
  EyeOff,
  FileCode2,
  FileText,
  KeyRound,
  Lock,
  Printer,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Unlock,
  XCircle,
} from 'lucide-react';
import { SeverityBadge, StatusBadge, SyncBadge } from '../components/Badges';
import { useRakshaMesh } from '../state/store';
import type {
  DecryptedEnvelopeResponse,
  EnclaveRawRecord,
  IncidentStatus,
  Severity,
  SupplierId,
  SyncState,
} from '../types/domain';
import { ApiError } from '../utils/api';
import { makeShortDigest } from '../utils/crypto';
import {
  buildMarkdownSummary,
  buildStructuredSummaryPayload,
  checkSummaryForLeakage,
  triggerFileDownload,
} from '../utils/export';
import { formatUtcTime, getOrgById, getPlaybookProgress } from '../utils/risk';

interface IncidentCapsulesScreenProps {
  onOpenSubmit: (componentId?: string) => void;
}

export const IncidentCapsulesScreen: React.FC<IncidentCapsulesScreenProps> = ({
  onOpenSubmit,
}) => {
  const {
    state,
    orgs,
    pushToast,
    openIncident,
    openComponent,
    openPlaybookForIncident,
    updateIncidentStatus,
    acknowledgeWarning,
    recordExportAudit,
    fetchOriginatorRawFields,
    decryptMyEnvelope,
    verifyIncidentLive,
  } = useRakshaMesh();

  const [query, setQuery] = useState('');
  const [severityFilter, setSeverityFilter] = useState<'all' | Severity>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | IncidentStatus>('all');
  const [syncFilter, setSyncFilter] = useState<'all' | SyncState>('all');
  const [rawRecord, setRawRecord] = useState<{ incidentId: string; data: EnclaveRawRecord } | null>(null);
  const [rawError, setRawError] = useState<{ incidentId: string; message: string } | null>(null);
  const [loadingRaw, setLoadingRaw] = useState(false);
  const [envelopeResult, setEnvelopeResult] = useState<{ incidentId: string; data: DecryptedEnvelopeResponse } | null>(null);
  const [envelopeError, setEnvelopeError] = useState<{ incidentId: string; message: string } | null>(null);
  const [decrypting, setDecrypting] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [verifyResult, setVerifyResult] = useState<{
    incidentId: string;
    tamperTest: boolean;
    valid: boolean;
    reason: string;
    checkedAt: string;
  } | null>(null);

  // Immediately clear decrypted/raw ephemeral views when switching session or capsule
  useEffect(() => {
    setRawRecord(null);
    setRawError(null);
    setEnvelopeResult(null);
    setEnvelopeError(null);
    setVerifyResult(null);
  }, [state.activeActor, state.selectedIncidentId]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return state.incidents.filter((inc) => {
      if (severityFilter !== 'all' && inc.severity !== severityFilter) return false;
      if (statusFilter !== 'all' && inc.status !== statusFilter) return false;
      if (syncFilter !== 'all' && inc.syncState !== syncFilter) return false;
      if (!q) return true;
      const cmp = state.components.find((c) => c.id === inc.componentId);
      return (
        inc.id.toLowerCase().includes(q) ||
        inc.title.toLowerCase().includes(q) ||
        (cmp?.name.toLowerCase().includes(q) ?? false)
      );
    });
  }, [state.incidents, state.components, query, severityFilter, statusFilter, syncFilter]);

  const hasActiveFilters =
    query.trim().length > 0 ||
    severityFilter !== 'all' ||
    statusFilter !== 'all' ||
    syncFilter !== 'all';

  const clearFilters = () => {
    setQuery('');
    setSeverityFilter('all');
    setStatusFilter('all');
    setSyncFilter('all');
  };

  const selected =
    filtered.find((i) => i.id === state.selectedIncidentId) ?? filtered[0] ?? null;

  const component = selected
    ? state.components.find((c) => c.id === selected.componentId)
    : undefined;

  const activeActorOrg = getOrgById(orgs, state.activeActor);
  const playbookProgress = selected ? getPlaybookProgress(selected) : { completed: 0, total: 0, percent: 0 };

  const activeRaw = selected && rawRecord?.incidentId === selected.id ? rawRecord.data : null;
  const activeRawError = selected && rawError?.incidentId === selected.id ? rawError.message : null;
  const activeEnvelope = selected && envelopeResult?.incidentId === selected.id ? envelopeResult.data : null;
  const activeEnvelopeError = selected && envelopeError?.incidentId === selected.id ? envelopeError.message : null;

  const handleRequestRawVault = async () => {
    if (!selected) return;
    if (activeRaw) {
      setRawRecord(null);
      return;
    }
    setLoadingRaw(true);
    setRawError(null);
    try {
      const data = await fetchOriginatorRawFields(selected.id);
      setRawRecord({ incidentId: selected.id, data });
      pushToast({
        kind: 'warning',
        title: 'Originator enclave decrypted',
        description: `Verified session owns ${selected.id}; raw fields fetched over authenticated API.`,
      });
    } catch (err) {
      const msg = err instanceof ApiError ? `HTTP ${err.status}: ${err.message}` : 'Enclave request failed.';
      setRawError({ incidentId: selected.id, message: msg });
      pushToast({
        kind: 'error',
        title: 'RBAC denied raw vault access',
        description: msg,
      });
    } finally {
      setLoadingRaw(false);
    }
  };

  const handleDecryptEnvelope = async () => {
    if (!selected) return;
    setDecrypting(true);
    setEnvelopeError(null);
    try {
      const data = await decryptMyEnvelope(selected.id);
      setEnvelopeResult({ incidentId: selected.id, data });
      pushToast({
        kind: 'success',
        title: 'ECDH envelope decrypted',
        description: `Verified recipient key ${data.keyId} opened ${selected.id}.`,
      });
    } catch (err) {
      const msg = err instanceof ApiError ? `HTTP ${err.status}: ${err.message}` : 'Envelope decryption failed.';
      setEnvelopeError({ incidentId: selected.id, message: msg });
      pushToast({
        kind: 'error',
        title: 'Envelope access denied',
        description: msg,
      });
    } finally {
      setDecrypting(false);
    }
  };

  const handleVerify = async (tamperTest = false) => {
    if (!selected) return;
    setVerifying(true);
    try {
      const res = await verifyIncidentLive(selected.id, tamperTest);
      setVerifyResult({
        incidentId: selected.id,
        tamperTest,
        valid: res.valid,
        reason: res.reason,
        checkedAt: res.checkedAt,
      });
      pushToast({
        kind: tamperTest ? 'warning' : res.valid ? 'success' : 'error',
        title: tamperTest
          ? 'Tamper simulation caught modification'
          : res.valid
            ? `Signature verified for ${selected.id}`
            : `Signature failed for ${selected.id}`,
      });
    } finally {
      setVerifying(false);
    }
  };

  const handleExportJson = () => {
    if (!selected) return;
    const payload = buildStructuredSummaryPayload(selected, component, orgs, state.incidents);
    const json = JSON.stringify(payload, null, 2);
    const leakCheck = checkSummaryForLeakage(selected, json, activeRaw?.fields ?? []);
    triggerFileDownload(json, `rakshamesh-${selected.id.toLowerCase()}-summary.json`, 'application/json');
    void recordExportAudit(selected.id, 'JSON', leakCheck.clean);
  };

  const handleExportMarkdown = () => {
    if (!selected) return;
    const md = buildMarkdownSummary(selected, component, orgs, state.incidents);
    const leakCheck = checkSummaryForLeakage(selected, md, activeRaw?.fields ?? []);
    triggerFileDownload(md, `rakshamesh-${selected.id.toLowerCase()}-summary.md`, 'text/markdown');
    void recordExportAudit(selected.id, 'Markdown', leakCheck.clean);
  };

  const handlePrint = () => {
    if (!selected) return;
    void recordExportAudit(selected.id, 'Print', true);
    window.print();
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4 no-print">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-widest text-teal-300">
            <ShieldAlert className="h-4 w-4" />
            Privacy-Preserving Incident Capsules
          </div>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-[#f1f5f9]">
            Incident Capsule Detail & Verification
          </h1>
          <p className="mt-1 text-sm text-[#a3b7cc]">
            Raw fields stay encrypted in the server&apos;s <span className="font-mono text-teal-200">AES-256-GCM</span> enclave vault. Every authorised recipient receives their own <span className="font-mono text-sky-200">ECDH-P256</span> envelope.
          </p>
        </div>

        <button
          type="button"
          onClick={() => onOpenSubmit()}
          className="inline-flex items-center gap-1.5 rounded-md bg-teal-500 px-3.5 py-2 text-xs font-bold text-[#041418] hover:bg-teal-400"
        >
          <ShieldAlert className="h-4 w-4" />
          New Suspicious Event
        </button>
      </div>

      <div className="grid gap-5 xl:grid-cols-12">
        {/* Capsule List Rail */}
        <aside className="space-y-3 rounded-xl border border-[#25364a] bg-[#101925] p-4 xl:col-span-4 no-print">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[#94a8bd]" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search capsule ID, title, component…"
              aria-label="Search incident capsules"
              className="w-full rounded-md border border-[#2a3f57] bg-[#0b131d] py-2 pl-9 pr-3 text-xs text-[#f1f5f9] placeholder-[#8fa3b8]"
            />
          </div>

          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter by severity">
            {(['all', 'critical', 'high', 'moderate', 'low'] as const).map((sev) => (
              <button
                key={sev}
                type="button"
                aria-pressed={severityFilter === sev}
                onClick={() => setSeverityFilter(sev)}
                className={`rounded border px-2 py-1 text-[11px] font-semibold uppercase tracking-wide ${
                  severityFilter === sev
                    ? 'border-teal-400/60 bg-teal-500/20 text-teal-100'
                    : 'border-[#25364a] bg-[#0c141e] text-[#a3b7cc] hover:text-white'
                }`}
              >
                {sev}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-2">
            <label className="block">
              <span className="sr-only">Filter by status</span>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as 'all' | IncidentStatus)}
                className="w-full rounded border border-[#2a3f57] bg-[#0b131d] px-2.5 py-1.5 text-[11px] font-semibold text-[#e6edf3]"
              >
                <option value="all">Status: All</option>
                <option value="triage">Triage</option>
                <option value="investigating">Investigating</option>
                <option value="contained">Contained</option>
                <option value="resolved">Resolved</option>
              </select>
            </label>
            <label className="block">
              <span className="sr-only">Filter by sync state</span>
              <select
                value={syncFilter}
                onChange={(e) => setSyncFilter(e.target.value as 'all' | SyncState)}
                className="w-full rounded border border-[#2a3f57] bg-[#0b131d] px-2.5 py-1.5 text-[11px] font-semibold text-[#e6edf3]"
              >
                <option value="all">Sync: All</option>
                <option value="synced">Synchronised</option>
                <option value="pending">Pending Sync</option>
                <option value="failed">Sync Failed</option>
              </select>
            </label>
          </div>

          <div className="space-y-2">
            {filtered.map((inc) => {
              const isSelected = selected?.id === inc.id;
              const cmp = state.components.find((c) => c.id === inc.componentId);
              return (
                <button
                  key={inc.id}
                  type="button"
                  onClick={() => openIncident(inc.id)}
                  className={`block w-full rounded-lg border p-3 text-left transition ${
                    isSelected
                      ? 'border-teal-400/70 bg-teal-500/12'
                      : 'border-[#213245] bg-[#0b131d] hover:border-[#35506e]'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span className="font-mono text-xs font-bold text-teal-200">{inc.id}</span>
                    <SeverityBadge severity={inc.severity} />
                  </div>
                  <div className="mt-1.5 text-xs font-semibold leading-snug text-[#f1f5f9]">
                    {inc.title}
                  </div>
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-1.5 text-[11px] text-[#a3b7cc]">
                    <span>{cmp?.name ?? inc.componentId}</span>
                    <div className="flex items-center gap-1.5">
                      <StatusBadge status={inc.status} />
                      {inc.syncState !== 'synced' && <SyncBadge syncState={inc.syncState} />}
                    </div>
                  </div>
                </button>
              );
            })}

            {filtered.length === 0 && (
              <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-[#2f455e] bg-[#0b131d] px-4 py-8 text-center">
                <Search className="h-6 w-6 text-[#94a8bd]" />
                <p className="mt-2 text-xs font-semibold text-[#f1f5f9]">No capsules match your filters</p>
                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={clearFilters}
                    className="mt-3 inline-flex items-center gap-1 rounded border border-teal-400/45 bg-teal-500/15 px-3 py-1.5 text-[11px] font-semibold text-teal-100 hover:bg-teal-500/25"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Clear filters
                  </button>
                )}
              </div>
            )}
          </div>
        </aside>

        {/* Capsule Detail View */}
        {selected ? (
          <div className="space-y-5 xl:col-span-8">
            <section className="print-card rounded-xl border border-[#25364a] bg-[#101925] p-5">
              <div className="mb-3 hidden border-b border-slate-300 pb-2 text-xs font-bold uppercase tracking-wider text-slate-700 print-only">
                RakshaMesh Redacted Incident Summary · {selected.tlp} · Synthetic Demo Data (Unclassified)
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-sm font-bold text-teal-200">{selected.id}</span>
                <span className="rounded border border-amber-400/45 bg-amber-500/12 px-2 py-0.5 font-mono text-[10px] font-semibold text-amber-100">
                  {selected.tlp}
                </span>
                <SeverityBadge severity={selected.severity} />
                <StatusBadge status={selected.status} />
                <SyncBadge syncState={selected.syncState} />
              </div>
              <h2 className="mt-2 text-lg font-bold text-[#f1f5f9]">{selected.title}</h2>
              <p className="mt-1.5 text-sm leading-relaxed text-[#cbd5e1]">{selected.summary}</p>

              <div className="mt-4 grid gap-3 border-t border-[#213245] pt-4 sm:grid-cols-2 lg:grid-cols-4">
                <div>
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-[#a3b7cc]">
                    Reporting Party
                  </div>
                  <div className="mt-0.5 text-xs font-medium text-[#f1f5f9]">
                    {activeRaw ? `${activeRaw.originOrgName} (Enclave)` : selected.reporterAlias}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-[#a3b7cc]">
                    Affected Asset
                  </div>
                  <div className="mt-0.5 font-mono text-xs text-teal-100">
                    {activeRaw ? activeRaw.affectedAssetInternal : selected.affectedAssetAlias}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-[#a3b7cc]">
                    Shared Component
                  </div>
                  <button
                    type="button"
                    onClick={() => openComponent(selected.componentId)}
                    className="mt-0.5 text-xs font-semibold text-sky-300 hover:underline"
                  >
                    {component ? `${component.name} ${component.version}` : selected.componentId}
                  </button>
                </div>
                <div>
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-[#a3b7cc]">
                    Detected (UTC)
                  </div>
                  <div className="mt-0.5 font-mono text-xs text-[#f1f5f9]">
                    {formatUtcTime(selected.detectedAt)}
                  </div>
                </div>
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[#213245] pt-4 no-print">
                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex items-center gap-1.5 text-xs text-[#a3b7cc]">
                    Status:
                    <select
                      value={selected.status}
                      onChange={(e) => void updateIncidentStatus(selected.id, e.target.value as IncidentStatus)}
                      className="rounded border border-[#304660] bg-[#0b131d] px-2 py-1 text-xs font-semibold text-[#f1f5f9]"
                    >
                      <option value="triage">Triage</option>
                      <option value="investigating">Investigating</option>
                      <option value="contained">Contained</option>
                      <option value="resolved">Resolved</option>
                    </select>
                  </label>
                  <button
                    type="button"
                    onClick={() => openPlaybookForIncident(selected.id)}
                    className="inline-flex items-center gap-1.5 rounded-md border border-sky-400/45 bg-sky-500/15 px-3 py-1.5 text-xs font-semibold text-sky-100 hover:bg-sky-500/25"
                  >
                    <ClipboardCheck className="h-3.5 w-3.5" />
                    Playbook ({playbookProgress.completed}/{playbookProgress.total})
                  </button>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button type="button" onClick={handleExportJson} className="inline-flex items-center gap-1 rounded border border-[#304660] bg-[#162333] px-2.5 py-1.5 text-[11px] font-semibold text-[#f1f5f9] hover:bg-[#1f3147]">
                    <Download className="h-3.5 w-3.5 text-teal-300" /> Export JSON
                  </button>
                  <button type="button" onClick={handleExportMarkdown} className="inline-flex items-center gap-1 rounded border border-[#304660] bg-[#162333] px-2.5 py-1.5 text-[11px] font-semibold text-[#f1f5f9] hover:bg-[#1f3147]">
                    <FileText className="h-3.5 w-3.5 text-sky-300" /> Markdown
                  </button>
                  <button type="button" onClick={handlePrint} className="inline-flex items-center gap-1 rounded border border-[#304660] bg-[#162333] px-2.5 py-1.5 text-[11px] font-semibold text-[#f1f5f9] hover:bg-[#1f3147]">
                    <Printer className="h-3.5 w-3.5 text-[#cbd5e1]" /> Print
                  </button>
                </div>
              </div>
            </section>

            {/* Partner Alerts Strip */}
            {selected.partnerWarnings.length > 0 && (
              <section className="print-card rounded-xl border border-orange-400/40 bg-orange-500/10 p-4">
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-orange-100">
                  <AlertTriangle className="h-4 w-4 text-orange-300" />
                  Shared-Component Partner Alerts ({selected.partnerWarnings.length})
                </div>
                <div className="mt-2.5 grid gap-2.5 sm:grid-cols-2">
                  {selected.partnerWarnings.map((w) => {
                    const org = getOrgById(orgs, w.supplierId);
                    const canAck = state.activeActor === w.supplierId || state.activeActor === 'cc-01';
                    return (
                      <div key={w.supplierId} className="flex flex-col justify-between rounded-lg border border-orange-400/30 bg-[#0c141e]/90 p-3">
                        <div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-bold text-[#f1f5f9]">{org.shortName} · {org.name}</span>
                            <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${w.status === 'acknowledged' ? 'bg-emerald-500/18 text-emerald-200' : 'bg-orange-500/25 text-orange-100'}`}>
                              {w.status}
                            </span>
                          </div>
                          <p className="mt-1 text-[11px] leading-relaxed text-[#cbd5e1]">{w.reason}</p>
                        </div>
                        <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-white/10 pt-2">
                          {w.status === 'acknowledged' ? (
                            <span className="text-[11px] text-emerald-200">Acked {w.acknowledgedAt ? formatUtcTime(w.acknowledgedAt) : ''}</span>
                          ) : canAck ? (
                            <button type="button" onClick={() => void acknowledgeWarning(selected.id, w.supplierId as SupplierId)} className="rounded bg-orange-400 px-2.5 py-1 text-[11px] font-bold text-[#1c0c02] hover:bg-orange-300 no-print">
                              Acknowledge as {org.shortName}
                            </button>
                          ) : (
                            <span className="text-[11px] text-[#a3b7cc]">Awaiting partner ack</span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {/* Redaction Vault & Signature / ECDH Panels */}
            <div className="grid gap-5 lg:grid-cols-2">
              <section className="print-card rounded-xl border border-[#25364a] bg-[#101925] p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <EyeOff className="h-4 w-4 text-teal-300" />
                    <h3 className="text-sm font-semibold text-[#f1f5f9]">Enclave Vault & Redaction</h3>
                  </div>
                  <span className="rounded border border-teal-400/35 bg-teal-500/12 px-2 py-0.5 font-mono text-[10px] font-semibold text-teal-100">
                    {selected.redactionStatus.policyName}
                  </span>
                </div>

                <div className="mt-3 flex flex-wrap gap-2 text-[11px]">
                  <span className="inline-flex items-center gap-1 rounded bg-[#162435] px-2 py-1 text-emerald-200">
                    <CheckCircle2 className="h-3.5 w-3.5" /> Vaulted AES-256-GCM
                  </span>
                  <span className="rounded bg-[#162435] px-2 py-1 font-mono text-teal-100">
                    {selected.redactionStatus.redactedFieldCount} fields scrubbed
                  </span>
                </div>

                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-md border border-[#213245] bg-[#0b131d] px-3 py-2 text-[11px]">
                  <span className="text-[#a3b7cc]">
                    Session: <strong className="text-[#f1f5f9]">{activeActorOrg.shortName}</strong>
                  </span>
                  <button
                    type="button"
                    disabled={loadingRaw}
                    onClick={() => void handleRequestRawVault()}
                    className="inline-flex items-center gap-1 font-semibold text-amber-200 hover:text-amber-100 disabled:opacity-50 no-print"
                  >
                    {activeRaw ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                    {loadingRaw ? 'Requesting…' : activeRaw ? 'Hide Raw Enclave' : 'Request Raw Vault (API)'}
                  </button>
                </div>

                {activeRawError && (
                  <div role="alert" className="mt-2.5 flex items-start gap-2 rounded-md border border-red-400/45 bg-red-500/12 p-2.5 text-[11px] text-red-100">
                    <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-300" />
                    <span>{activeRawError}</span>
                  </div>
                )}

                <ul className="mt-3 space-y-2">
                  {selected.redactionStatus.fields.map((f) => {
                    const rawMatch = activeRaw?.fields.find((rf) => rf.field === f.field);
                    return (
                      <li key={f.field} className="rounded-md border border-[#1f2f42] bg-[#0b131d] px-3 py-2 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-medium text-[#f1f5f9]">{f.label}</span>
                          <span className="text-[10px] text-[#94a8bd]">{f.reason}</span>
                        </div>
                        <div className="mt-1 font-mono text-[11px]">
                          {rawMatch ? (
                            <span className="text-amber-200">{rawMatch.originalValue}</span>
                          ) : (
                            <span className="text-teal-200">{f.redactedValue}</span>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </section>

              <section className="print-card rounded-xl border border-[#25364a] bg-[#101925] p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <KeyRound className="h-4 w-4 text-sky-300" />
                    <h3 className="text-sm font-semibold text-[#f1f5f9]">Signature & ECDH Envelope</h3>
                  </div>
                  <span className="inline-flex items-center gap-1 rounded border border-emerald-400/45 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold uppercase text-emerald-100">
                    <ShieldCheck className="h-3 w-3" /> Signed
                  </span>
                </div>

                <dl className="mt-3 space-y-2 rounded-lg border border-[#1f2f42] bg-[#0b131d] p-3 text-xs">
                  <div className="flex justify-between gap-3">
                    <dt className="text-[#a3b7cc]">Algorithm</dt>
                    <dd className="font-mono text-[#f1f5f9]">{selected.signature.algorithm}</dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-[#a3b7cc]">Key ID</dt>
                    <dd className="font-mono text-sky-200">{selected.signature.keyId}</dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-[#a3b7cc]">Payload Digest</dt>
                    <dd className="font-mono text-teal-200" title={selected.signature.payloadDigest}>
                      {makeShortDigest(selected.signature.payloadDigest, 12, 8)}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-[#a3b7cc]">Envelope Scheme</dt>
                    <dd className="font-mono text-[10px] text-[#dbe6f2]">ECDH-P256 / AES-256-GCM</dd>
                  </div>
                </dl>

                <div className="mt-3 flex flex-wrap gap-2 no-print">
                  <button type="button" disabled={verifying} onClick={() => void handleVerify(false)} className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-md border border-sky-400/45 bg-sky-500/20 px-3 py-2 text-xs font-semibold text-sky-100 hover:bg-sky-500/30 disabled:opacity-50">
                    <ShieldCheck className="h-3.5 w-3.5" />
                    {verifying ? 'Verifying…' : 'Verify Signature'}
                  </button>
                  <button type="button" disabled={verifying} onClick={() => void handleVerify(true)} className="inline-flex items-center justify-center gap-1.5 rounded-md border border-[#304660] bg-[#162333] px-3 py-2 text-xs font-semibold text-[#dbe6f2] hover:bg-[#1f3147] disabled:opacity-50">
                    Tamper Test
                  </button>
                  <button type="button" disabled={decrypting} onClick={() => void handleDecryptEnvelope()} className="inline-flex w-full items-center justify-center gap-1.5 rounded-md border border-teal-400/45 bg-teal-500/15 px-3 py-2 text-xs font-semibold text-teal-100 hover:bg-teal-500/25 disabled:opacity-50">
                    <Unlock className="h-3.5 w-3.5" />
                    {decrypting ? 'Decrypting ECDH envelope…' : `Decrypt My Envelope (${activeActorOrg.shortName})`}
                  </button>
                </div>

                {activeEnvelopeError && (
                  <div role="alert" className="mt-2.5 flex items-start gap-2 rounded-md border border-red-400/45 bg-red-500/12 p-2.5 text-[11px] text-red-100">
                    <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-300" />
                    <span>{activeEnvelopeError}</span>
                  </div>
                )}

                {activeEnvelope && (
                  <div className="mt-2.5 rounded-lg border border-teal-400/40 bg-teal-500/10 p-3 text-[11px] text-teal-50">
                    <div className="font-semibold">Decrypted Recipient Envelope ({activeEnvelope.recipientOrgId})</div>
                    <div className="mt-1 font-mono text-[10px] text-teal-200">{activeEnvelope.scheme} · Key {activeEnvelope.keyId}</div>
                    <p className="mt-1 text-[#e6edf3]">{activeEnvelope.payload.summary}</p>
                  </div>
                )}

                {verifyResult && verifyResult.incidentId === selected.id && (
                  <div
                    role="status"
                    className={`mt-3 flex items-start gap-2 rounded-lg border p-3 text-xs ${
                      verifyResult.tamperTest
                        ? 'border-amber-400/45 bg-amber-500/12 text-amber-100'
                        : verifyResult.valid
                          ? 'border-emerald-400/45 bg-emerald-500/12 text-emerald-100'
                          : 'border-red-400/45 bg-red-500/12 text-red-100'
                    }`}
                  >
                    {verifyResult.valid ? (
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-300" />
                    ) : (
                      <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
                    )}
                    <div>
                      <div className="font-semibold">
                        {verifyResult.tamperTest ? 'Tamper Detection Result' : verifyResult.valid ? 'Signature Verified' : 'Verification Failed'}
                      </div>
                      <p className="mt-0.5 leading-relaxed">{verifyResult.reason}</p>
                    </div>
                  </div>
                )}
              </section>
            </div>

            {/* Statistical Anomaly Scoring Breakdown */}
            {selected.anomalyAnalysis && (
              <section className="print-card rounded-xl border border-[#25364a] bg-[#101925] p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Activity className="h-4 w-4 text-sky-300" />
                    <h3 className="text-sm font-semibold text-[#f1f5f9]">
                      Statistical Anomaly Analysis
                    </h3>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-bold text-teal-200">
                      {selected.anomalyAnalysis.score}/100
                    </span>
                    <SeverityBadge severity={selected.anomalyAnalysis.tier} />
                  </div>
                </div>
                <p className="mt-1 text-[11px] text-[#a3b7cc]">{selected.anomalyAnalysis.model}</p>
                <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {selected.anomalyAnalysis.contributions.map((c) => (
                    <div key={c.feature} className="rounded-md border border-[#1f2f42] bg-[#0b131d] p-2.5 text-xs">
                      <div className="font-medium text-[#f1f5f9]">{c.feature}</div>
                      <div className="mt-1 flex items-center justify-between font-mono text-[11px] text-[#a3b7cc]">
                        <span>obs {c.observed} vs {c.baseline}</span>
                        <span className="font-bold text-sky-200">z={c.zScore} (+{c.contribution})</span>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* Indicators */}
            <section className="print-card rounded-xl border border-[#25364a] bg-[#101925] p-5">
              <div className="flex items-center gap-2">
                <FileCode2 className="h-4 w-4 text-amber-300" />
                <h3 className="text-sm font-semibold text-[#f1f5f9]">
                  Defensive Indicators ({selected.indicators.length})
                </h3>
              </div>
              <div className="mt-3 overflow-x-auto">
                <table className="w-full min-w-[540px] text-left text-xs">
                  <thead className="bg-[#0c141e] text-[10px] uppercase tracking-wider text-[#a3b7cc]">
                    <tr>
                      <th className="px-3 py-2 font-semibold">Type</th>
                      <th className="px-3 py-2 font-semibold">Observed Value</th>
                      <th className="px-3 py-2 font-semibold">Confidence</th>
                      <th className="px-3 py-2 font-semibold">Defensive Note</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1d2d40]">
                    {selected.indicators.map((ind) => (
                      <tr key={ind.id}>
                        <td className="px-3 py-2.5 font-mono text-[11px] text-teal-200">{ind.type}</td>
                        <td className="px-3 py-2.5 font-mono text-[11px] text-[#f1f5f9]">{ind.value}</td>
                        <td className="px-3 py-2.5 uppercase text-[#dbe6f2]">{ind.confidence}</td>
                        <td className="px-3 py-2.5 text-[#c2d2e2]">{ind.note}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            {/* Timeline */}
            <section className="print-card rounded-xl border border-[#25364a] bg-[#101925] p-5">
              <div className="flex items-center gap-2">
                <Clock className="h-4 w-4 text-sky-300" />
                <h3 className="text-sm font-semibold text-[#f1f5f9]">
                  Capsule Timeline ({selected.timeline.length})
                </h3>
              </div>
              <ol className="mt-4 space-y-3 border-l border-[#2a3f57] pl-4">
                {selected.timeline.map((ev) => (
                  <li key={ev.id} className="relative">
                    <span
                      className={`absolute -left-[21px] top-1.5 h-2.5 w-2.5 rounded-full border-2 border-[#0f1722] ${
                        ev.syncState === 'failed'
                          ? 'bg-red-400'
                          : ev.syncState === 'pending'
                            ? 'bg-amber-300'
                            : 'bg-teal-400'
                      }`}
                    />
                    <div className="rounded-lg border border-[#1f2f42] bg-[#0b131d] p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs font-semibold text-[#f1f5f9]">{ev.actor}</span>
                          <span className="rounded bg-[#1a283a] px-1.5 py-0.5 text-[10px] font-semibold uppercase text-[#cbd5e1]">
                            {ev.kind}
                          </span>
                          {ev.syncState !== 'synced' && <SyncBadge syncState={ev.syncState} />}
                        </div>
                        <span className="font-mono text-[10px] text-[#94a8bd]">
                          {formatUtcTime(ev.timestamp)}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-[#cbd5e1]">{ev.message}</p>
                      {ev.detail && <p className="mt-1 font-mono text-[11px] text-teal-200">{ev.detail}</p>}
                    </div>
                  </li>
                ))}
              </ol>
            </section>
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[#2f455e] bg-[#101925] p-12 text-center xl:col-span-8">
            <ShieldAlert className="h-9 w-9 text-[#94a8bd]" />
            <h2 className="mt-3 text-base font-bold text-[#f1f5f9]">No capsule selected</h2>
            <p className="mt-1 max-w-sm text-xs text-[#a3b7cc]">
              Adjust or clear your filter criteria to inspect available capsules.
            </p>
            {hasActiveFilters && (
              <button type="button" onClick={clearFilters} className="mt-4 rounded-md border border-[#304660] bg-[#162333] px-3.5 py-2 text-xs font-semibold text-[#f1f5f9] hover:bg-[#1f3147]">
                Clear Filters
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
