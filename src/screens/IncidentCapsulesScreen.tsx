import React, { useEffect, useMemo, useState } from 'react';
import {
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
  XCircle,
} from 'lucide-react';
import { SeverityBadge, StatusBadge, SyncBadge } from '../components/Badges';
import { useRakshaMesh } from '../state/store';
import type { IncidentStatus, Severity, SupplierId, SyncState } from '../types/domain';
import { canonicalFromIncident, makeShortDigest, verifyCapsuleSignature } from '../utils/crypto';
import {
  buildMarkdownSummary,
  buildStructuredSummaryPayload,
  checkSummaryForLeakage,
  triggerFileDownload,
} from '../utils/export';
import {
  canSeeUnredactedFields,
  formatUtcTime,
  getOrgById,
  getPlaybookProgress,
} from '../utils/risk';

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
  } = useRakshaMesh();

  const [query, setQuery] = useState('');
  const [severityFilter, setSeverityFilter] = useState<'all' | Severity>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | IncidentStatus>('all');
  const [syncFilter, setSyncFilter] = useState<'all' | SyncState>('all');
  const [viewRaw, setViewRaw] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [verifyResult, setVerifyResult] = useState<{
    incidentId: string;
    tamperTest: boolean;
    valid: boolean;
    reason: string;
    checkedAt: string;
  } | null>(null);

  // Never keep raw originator view toggled open when switching active organisation
  useEffect(() => {
    setViewRaw(false);
  }, [state.activeActor]);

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

  const canViewInternal = selected
    ? canSeeUnredactedFields(state.activeActor, selected.originOrgId)
    : false;

  const activeActorOrg = getOrgById(orgs, state.activeActor);
  const originOrg = selected ? getOrgById(orgs, selected.originOrgId) : undefined;
  const playbookProgress = selected ? getPlaybookProgress(selected) : { completed: 0, total: 0, percent: 0 };

  const handleVerify = async (tamperTest = false) => {
    if (!selected) return;
    setVerifying(true);
    try {
      const payload = tamperTest
        ? `${canonicalFromIncident(selected)}::TAMPERED_BYTE`
        : canonicalFromIncident(selected);
      const res = await verifyCapsuleSignature(payload, selected.signature);
      setVerifyResult({
        incidentId: selected.id,
        tamperTest,
        valid: res.valid,
        reason: tamperTest
          ? res.valid
            ? 'Unexpected pass'
            : 'Tamper detection succeeded: altering 1 byte invalidated the cryptographic digest and ECDSA signature.'
          : res.reason,
        checkedAt: res.checkedAt,
      });
      pushToast({
        kind: tamperTest ? 'warning' : res.valid ? 'success' : 'error',
        title: tamperTest
          ? 'Tamper simulation caught modification'
          : res.valid
            ? `Signature verified for ${selected.id}`
            : `Signature failed for ${selected.id}`,
        description: tamperTest
          ? 'Altered payload digest rejected without modifying stored capsule.'
          : undefined,
      });
    } finally {
      setVerifying(false);
    }
  };

  const handleExportJson = () => {
    if (!selected) return;
    const payload = buildStructuredSummaryPayload(selected, component, orgs, state.incidents);
    const json = JSON.stringify(payload, null, 2);
    const leakCheck = checkSummaryForLeakage(selected, json);
    triggerFileDownload(
      json,
      `rakshamesh-${selected.id.toLowerCase()}-summary.json`,
      'application/json',
    );
    recordExportAudit(selected.id, 'JSON', leakCheck.clean);
  };

  const handleExportMarkdown = () => {
    if (!selected) return;
    const md = buildMarkdownSummary(selected, component, orgs, state.incidents);
    const leakCheck = checkSummaryForLeakage(selected, md);
    triggerFileDownload(
      md,
      `rakshamesh-${selected.id.toLowerCase()}-summary.md`,
      'text/markdown',
    );
    recordExportAudit(selected.id, 'Markdown', leakCheck.clean);
  };

  const handlePrint = () => {
    if (!selected) return;
    recordExportAudit(selected.id, 'Print', true);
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
            Switch the active organisation in the top bar to confirm originator-only fields stay sealed from partner suppliers and the Coordination Centre.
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
                  onClick={() => {
                    openIncident(inc.id);
                    setVerifyResult(null);
                    setViewRaw(false);
                  }}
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
                <p className="mt-2 text-xs font-semibold text-[#f1f5f9]">
                  No capsules match your filters
                </p>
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
              <div className="hidden print-only mb-3 border-b border-slate-300 pb-2 text-xs font-bold uppercase tracking-wider text-slate-700">
                RakshaMesh Redacted Incident Summary · {selected.tlp} · Synthetic Demo Data (Unclassified)
              </div>

              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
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
                </div>
              </div>

              <div className="mt-4 grid gap-3 border-t border-[#213245] pt-4 sm:grid-cols-2 lg:grid-cols-4">
                <div>
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-[#a3b7cc]">
                    Reporting Party
                  </div>
                  <div className="mt-0.5 text-xs font-medium text-[#f1f5f9]">
                    {canViewInternal && originOrg
                      ? `${originOrg.name} (Originator)`
                      : selected.reporterAlias}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-[#a3b7cc]">
                    Affected Asset
                  </div>
                  <div className="mt-0.5 font-mono text-xs text-teal-100">
                    {canViewInternal && viewRaw
                      ? selected.affectedAssetInternal
                      : selected.affectedAssetAlias}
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
                      onChange={(e) =>
                        updateIncidentStatus(selected.id, e.target.value as IncidentStatus)
                      }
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
                  <button
                    type="button"
                    onClick={handleExportJson}
                    className="inline-flex items-center gap-1 rounded border border-[#304660] bg-[#162333] px-2.5 py-1.5 text-[11px] font-semibold text-[#f1f5f9] hover:bg-[#1f3147]"
                  >
                    <Download className="h-3.5 w-3.5 text-teal-300" />
                    Export JSON
                  </button>
                  <button
                    type="button"
                    onClick={handleExportMarkdown}
                    className="inline-flex items-center gap-1 rounded border border-[#304660] bg-[#162333] px-2.5 py-1.5 text-[11px] font-semibold text-[#f1f5f9] hover:bg-[#1f3147]"
                  >
                    <FileText className="h-3.5 w-3.5 text-sky-300" />
                    Markdown
                  </button>
                  <button
                    type="button"
                    onClick={handlePrint}
                    className="inline-flex items-center gap-1 rounded border border-[#304660] bg-[#162333] px-2.5 py-1.5 text-[11px] font-semibold text-[#f1f5f9] hover:bg-[#1f3147]"
                  >
                    <Printer className="h-3.5 w-3.5 text-[#cbd5e1]" />
                    Print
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
                      <div
                        key={w.supplierId}
                        className="flex flex-col justify-between rounded-lg border border-orange-400/30 bg-[#0c141e]/90 p-3"
                      >
                        <div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-bold text-[#f1f5f9]">
                              {org.shortName} · {org.name}
                            </span>
                            <span
                              className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                                w.status === 'acknowledged'
                                  ? 'bg-emerald-500/18 text-emerald-200'
                                  : 'bg-orange-500/25 text-orange-100'
                              }`}
                            >
                              {w.status}
                            </span>
                          </div>
                          <p className="mt-1 text-[11px] leading-relaxed text-[#cbd5e1]">{w.reason}</p>
                        </div>
                        <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-white/10 pt-2">
                          {w.status === 'acknowledged' ? (
                            <span className="text-[11px] text-emerald-200">
                              Acked {w.acknowledgedAt ? formatUtcTime(w.acknowledgedAt) : ''}
                            </span>
                          ) : canAck ? (
                            <button
                              type="button"
                              onClick={() => acknowledgeWarning(selected.id, w.supplierId as SupplierId)}
                              className="rounded bg-orange-400 px-2.5 py-1 text-[11px] font-bold text-[#1c0c02] hover:bg-orange-300 no-print"
                            >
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

            {/* Redaction Status & Signature Status */}
            <div className="grid gap-5 lg:grid-cols-2">
              <section className="print-card rounded-xl border border-[#25364a] bg-[#101925] p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <EyeOff className="h-4 w-4 text-teal-300" />
                    <h3 className="text-sm font-semibold text-[#f1f5f9]">Redaction Status</h3>
                  </div>
                  <span className="rounded border border-teal-400/35 bg-teal-500/12 px-2 py-0.5 font-mono text-[10px] font-semibold text-teal-100">
                    {selected.redactionStatus.policyName}
                  </span>
                </div>

                <div className="mt-3 flex flex-wrap gap-2 text-[11px]">
                  <span className="inline-flex items-center gap-1 rounded bg-[#162435] px-2 py-1 text-emerald-200">
                    <CheckCircle2 className="h-3.5 w-3.5" /> PII Removed
                  </span>
                  <span className="inline-flex items-center gap-1 rounded bg-[#162435] px-2 py-1 text-emerald-200">
                    <CheckCircle2 className="h-3.5 w-3.5" /> Topology Masked
                  </span>
                  <span className="rounded bg-[#162435] px-2 py-1 font-mono text-teal-100">
                    {selected.redactionStatus.redactedFieldCount} fields scrubbed
                  </span>
                </div>

                <div className="mt-3 flex items-center justify-between gap-2 rounded-md border border-[#213245] bg-[#0b131d] px-3 py-2 text-[11px]">
                  <span className="text-[#a3b7cc]">
                    Viewing as: <strong className="text-[#f1f5f9]">{activeActorOrg.shortName}</strong>
                  </span>
                  {canViewInternal ? (
                    <button
                      type="button"
                      onClick={() => setViewRaw((v) => !v)}
                      className="inline-flex items-center gap-1 font-semibold text-amber-200 hover:text-amber-100 no-print"
                    >
                      {viewRaw ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                      {viewRaw ? 'Show Redacted View' : 'Show Originator Raw View'}
                    </button>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-teal-200">
                      <Lock className="h-3 w-3" /> Raw values sealed
                    </span>
                  )}
                </div>

                <ul className="mt-3 space-y-2">
                  {selected.redactionStatus.fields.map((f) => (
                    <li key={f.field} className="rounded-md border border-[#1f2f42] bg-[#0b131d] px-3 py-2 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-medium text-[#f1f5f9]">{f.label}</span>
                        <span className="text-[10px] text-[#94a8bd]">{f.reason}</span>
                      </div>
                      <div className="mt-1 font-mono text-[11px]">
                        {canViewInternal && viewRaw ? (
                          <span className="text-amber-200">{f.originalValue}</span>
                        ) : (
                          <span className="text-teal-200">{f.redactedValue}</span>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              </section>

              <section className="print-card rounded-xl border border-[#25364a] bg-[#101925] p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <KeyRound className="h-4 w-4 text-sky-300" />
                    <h3 className="text-sm font-semibold text-[#f1f5f9]">Signature Status</h3>
                  </div>
                  <span className="inline-flex items-center gap-1 rounded border border-emerald-400/45 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold uppercase text-emerald-100">
                    <ShieldCheck className="h-3 w-3" /> Signed & Verified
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
                    <dt className="text-[#a3b7cc]">Signed At</dt>
                    <dd className="font-mono text-[#f1f5f9]">
                      {formatUtcTime(selected.signature.signedAt)}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-[#a3b7cc]">Payload Digest</dt>
                    <dd className="font-mono text-teal-200" title={selected.signature.payloadDigest}>
                      {makeShortDigest(selected.signature.payloadDigest, 12, 8)}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-[#a3b7cc]">Signature</dt>
                    <dd className="font-mono text-[#cbd5e1]" title={selected.signature.signatureValue}>
                      {makeShortDigest(selected.signature.signatureValue, 12, 8)}
                    </dd>
                  </div>
                </dl>

                <div className="mt-3 flex flex-wrap gap-2 no-print">
                  <button
                    type="button"
                    disabled={verifying}
                    onClick={() => void handleVerify(false)}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-md border border-sky-400/45 bg-sky-500/20 px-3 py-2 text-xs font-semibold text-sky-100 hover:bg-sky-500/30 disabled:opacity-50"
                  >
                    <ShieldCheck className="h-3.5 w-3.5" />
                    {verifying ? 'Verifying…' : 'Verify Signature Live'}
                  </button>
                  <button
                    type="button"
                    disabled={verifying}
                    onClick={() => void handleVerify(true)}
                    className="inline-flex items-center justify-center gap-1.5 rounded-md border border-[#304660] bg-[#162333] px-3 py-2 text-xs font-semibold text-[#dbe6f2] hover:bg-[#1f3147] disabled:opacity-50"
                  >
                    Test Tamper Detection
                  </button>
                </div>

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
                        {verifyResult.tamperTest
                          ? 'Read-Only Tamper Simulation Result'
                          : verifyResult.valid
                            ? 'Cryptographic Verification Passed'
                            : 'Verification Failed'}
                      </div>
                      <p className="mt-0.5 leading-relaxed">{verifyResult.reason}</p>
                    </div>
                  </div>
                )}
              </section>
            </div>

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
                        <td className="px-3 py-2.5 font-mono text-[11px] text-teal-200">
                          {ind.type}
                        </td>
                        <td className="px-3 py-2.5 font-mono text-[11px] text-[#f1f5f9]">
                          {ind.value}
                        </td>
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
                      {ev.detail && (
                        <p className="mt-1 font-mono text-[11px] text-teal-200">{ev.detail}</p>
                      )}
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
              Adjust or clear your search/filter criteria to inspect available incident capsules, or submit a new suspicious event.
            </p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={clearFilters}
                  className="rounded-md border border-[#304660] bg-[#162333] px-3.5 py-2 text-xs font-semibold text-[#f1f5f9] hover:bg-[#1f3147]"
                >
                  Clear Filters
                </button>
              )}
              <button
                type="button"
                onClick={() => onOpenSubmit()}
                className="rounded-md bg-teal-500 px-3.5 py-2 text-xs font-bold text-[#041418] hover:bg-teal-400"
              >
                Submit Event
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
