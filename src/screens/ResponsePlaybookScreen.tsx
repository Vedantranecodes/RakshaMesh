import React, { useMemo } from 'react';
import {
  BellRing,
  CheckCircle2,
  Circle,
  ClipboardCheck,
  Download,
  FileText,
  Printer,
  Shield,
  Unplug,
} from 'lucide-react';
import { SeverityBadge, StatusBadge, SyncBadge } from '../components/Badges';
import { useRakshaMesh } from '../state/store';
import type { PlaybookStageId } from '../types/domain';
import {
  buildMarkdownSummary,
  buildStructuredSummaryPayload,
  triggerFileDownload,
} from '../utils/export';
import { formatUtcTime, getPlaybookProgress } from '../utils/risk';

const STAGES: Array<{
  id: PlaybookStageId;
  title: string;
  subtitle: string;
  icon: React.FC<{ className?: string }>;
  accent: string;
}> = [
  {
    id: 'evidence',
    title: '1. Evidence Preservation',
    subtitle: 'Freeze baseline digests and verify capsule authenticity before remediation.',
    icon: Shield,
    accent: 'text-teal-300 border-teal-500/35 bg-teal-500/10',
  },
  {
    id: 'isolate',
    title: '2. Isolate Asset',
    subtitle: 'Contain affected component nodes offline without disrupting safe-state services.',
    icon: Unplug,
    accent: 'text-orange-300 border-orange-500/35 bg-orange-500/10',
  },
  {
    id: 'notify',
    title: '3. Notify Partner',
    subtitle: 'Share redacted advisories with affected suppliers and confirm acknowledgement.',
    icon: BellRing,
    accent: 'text-amber-200 border-amber-500/35 bg-amber-500/10',
  },
  {
    id: 'report',
    title: '4. Prepare Report',
    subtitle: 'Validate redaction compliance and export the structured coordination summary.',
    icon: FileText,
    accent: 'text-sky-300 border-sky-500/35 bg-sky-500/10',
  },
];

export const ResponsePlaybookScreen: React.FC = () => {
  const {
    state,
    orgs,
    openIncident,
    openPlaybookForIncident,
    togglePlaybookStep,
    updatePlaybookNote,
    recordExportAudit,
  } = useRakshaMesh();

  const selected =
    state.incidents.find((i) => i.id === state.selectedIncidentId) ?? state.incidents[0];

  const component = useMemo(
    () => state.components.find((c) => c.id === selected?.componentId),
    [state.components, selected],
  );

  if (!selected) {
    return (
      <div className="rounded-xl border border-[#25364a] bg-[#101925] p-8 text-center text-sm text-[#9fb0c3]">
        No incident capsules available.
      </div>
    );
  }

  const progress = getPlaybookProgress(selected);

  const handleExportJson = () => {
    const payload = buildStructuredSummaryPayload(selected, component, orgs, state.incidents);
    triggerFileDownload(
      JSON.stringify(payload, null, 2),
      `rakshamesh-${selected.id.toLowerCase()}-summary.json`,
      'application/json',
    );
    recordExportAudit(selected.id, 'JSON');
  };

  const handleExportMarkdown = () => {
    const md = buildMarkdownSummary(selected, component, orgs, state.incidents);
    triggerFileDownload(
      md,
      `rakshamesh-${selected.id.toLowerCase()}-summary.md`,
      'text/markdown',
    );
    recordExportAudit(selected.id, 'Markdown');
  };

  const handlePrint = () => {
    recordExportAudit(selected.id, 'Print');
    window.print();
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 no-print">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-widest text-teal-300">
            <ClipboardCheck className="h-4 w-4" />
            Guided Defensive Workflow
          </div>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-[#f1f5f9]">
            Response Playbook
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-[#9fb0c3]">
            Execute and audit evidence preservation, asset isolation, partner notification, and structured summary reporting. Changes persist offline and sync automatically.
          </p>
        </div>

        <label className="block">
          <span className="block text-[10px] font-semibold uppercase tracking-wider text-[#9fb0c3]">
            Bound Incident Capsule
          </span>
          <select
            value={selected.id}
            onChange={(e) => openPlaybookForIncident(e.target.value)}
            className="mt-1 rounded-md border border-[#304660] bg-[#0b131d] px-3 py-2 text-xs font-semibold text-[#f1f5f9]"
          >
            {state.incidents.map((inc) => (
              <option key={inc.id} value={inc.id}>
                {inc.id} — {inc.title.slice(0, 46)}
                {inc.title.length > 46 ? '…' : ''}
              </option>
            ))}
          </select>
        </label>
      </div>

      {/* Bound Incident Summary & Progress */}
      <section className="print-card rounded-xl border border-[#25364a] bg-[#101925] p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => openIncident(selected.id)}
                className="font-mono text-sm font-bold text-teal-200 hover:underline"
              >
                {selected.id}
              </button>
              <SeverityBadge severity={selected.severity} />
              <StatusBadge status={selected.status} />
              <SyncBadge syncState={selected.syncState} />
            </div>
            <h2 className="mt-1.5 text-base font-bold text-[#f1f5f9]">{selected.title}</h2>
            <p className="mt-1 text-xs text-[#9fb0c3]">
              Component: {component ? `${component.name} ${component.version}` : selected.componentId} · {selected.partnerWarnings.length} shared-component partner{selected.partnerWarnings.length === 1 ? '' : 's'} notified
            </p>
          </div>

          <div className="min-w-[180px] text-right">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[#9fb0c3]">
              Playbook Completion
            </div>
            <div className="mt-1 font-mono text-2xl font-bold text-teal-200">
              {progress.percent}%{' '}
              <span className="text-xs font-normal text-[#9fb0c3]">
                ({progress.completed}/{progress.total})
              </span>
            </div>
          </div>
        </div>

        <div className="mt-4 h-2.5 w-full overflow-hidden rounded-full bg-[#1a293a]">
          <div
            className="h-full rounded-full bg-gradient-to-r from-teal-500 to-sky-400 transition-all duration-500"
            style={{ width: `${progress.percent}%` }}
          />
        </div>

        {/* Stage Pills */}
        <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {STAGES.map((stage) => {
            const steps = selected.playbook.filter((s) => s.stage === stage.id);
            const done = steps.filter((s) => s.completed).length;
            return (
              <div
                key={stage.id}
                className="flex items-center justify-between rounded-lg border border-[#1f2f42] bg-[#0b131d] px-3 py-2 text-xs"
              >
                <span className="font-medium text-[#e6edf3]">{stage.title.replace(/^\d+\.\s/, '')}</span>
                <span
                  className={`font-mono font-bold ${
                    done === steps.length ? 'text-emerald-300' : 'text-amber-200'
                  }`}
                >
                  {done}/{steps.length}
                </span>
              </div>
            );
          })}
        </div>
      </section>

      {/* Playbook Stages */}
      <div className="grid gap-5 lg:grid-cols-2">
        {STAGES.map((stage) => {
          const Icon = stage.icon;
          const steps = selected.playbook.filter((s) => s.stage === stage.id);
          return (
            <section
              key={stage.id}
              className="print-card flex flex-col rounded-xl border border-[#25364a] bg-[#101925] p-5"
            >
              <div className="flex items-start gap-3">
                <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border ${stage.accent}`}>
                  <Icon className="h-4.5 w-4.5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-[#f1f5f9]">{stage.title}</h3>
                  <p className="mt-0.5 text-xs leading-relaxed text-[#9fb0c3]">{stage.subtitle}</p>
                </div>
              </div>

              <div className="mt-4 space-y-3">
                {steps.map((step) => (
                  <div
                    key={step.id}
                    className={`rounded-lg border p-3.5 transition ${
                      step.completed
                        ? 'border-emerald-500/35 bg-emerald-500/8'
                        : 'border-[#213245] bg-[#0b131d]'
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      <button
                        type="button"
                        onClick={() => togglePlaybookStep(selected.id, step.id)}
                        className="mt-0.5 shrink-0 text-teal-300 hover:text-teal-200"
                        aria-label={
                          step.completed
                            ? `Mark "${step.title}" incomplete`
                            : `Mark "${step.title}" complete`
                        }
                      >
                        {step.completed ? (
                          <CheckCircle2 className="h-5 w-5 text-emerald-400" />
                        ) : (
                          <Circle className="h-5 w-5 text-[#5b738d]" />
                        )}
                      </button>

                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span
                            className={`text-xs font-semibold ${
                              step.completed ? 'text-emerald-100' : 'text-[#f1f5f9]'
                            }`}
                          >
                            {step.title}
                          </span>
                          <span className="rounded bg-[#1a283a] px-1.5 py-0.5 font-mono text-[10px] text-[#cbd5e1]">
                            SLA {step.slaMinutes}m
                          </span>
                        </div>
                        <p className="mt-1 text-xs leading-relaxed text-[#a9bccf]">
                          {step.description}
                        </p>
                        <div className="mt-2 flex flex-wrap items-center gap-3 text-[11px] text-[#8ca2b8]">
                          <span>Owner: {step.ownerRole}</span>
                          {step.completedAt && (
                            <span className="font-mono text-emerald-300">
                              Done {formatUtcTime(step.completedAt)}
                            </span>
                          )}
                        </div>

                        <input
                          type="text"
                          value={step.note}
                          onChange={(e) => updatePlaybookNote(selected.id, step.id, e.target.value)}
                          placeholder="Add operator verification note (stored locally)…"
                          className="mt-2.5 w-full rounded border border-[#26384d] bg-[#0f1824] px-2.5 py-1.5 text-[11px] text-[#e6edf3] placeholder-[#688099] no-print"
                        />
                        {step.note && (
                          <p className="mt-1 hidden text-[11px] text-slate-700 print-only">
                            Note: {step.note}
                          </p>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              {/* Export Controls attached directly to Stage 4 */}
              {stage.id === 'report' && (
                <div className="mt-4 rounded-lg border border-sky-500/35 bg-sky-500/10 p-3.5 no-print">
                  <div className="text-xs font-semibold text-sky-100">
                    Export Structured Incident Summary (TLP:AMBER Redacted)
                  </div>
                  <p className="mt-0.5 text-[11px] text-sky-100/80">
                    Generating an export automatically checks off &ldquo;Export signed incident summary bundle&rdquo; and logs the audit entry.
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={handleExportJson}
                      className="inline-flex items-center gap-1.5 rounded-md bg-teal-500 px-3 py-1.5 text-xs font-bold text-[#041418] hover:bg-teal-400"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Download JSON
                    </button>
                    <button
                      type="button"
                      onClick={handleExportMarkdown}
                      className="inline-flex items-center gap-1.5 rounded-md border border-sky-400/50 bg-sky-500/20 px-3 py-1.5 text-xs font-semibold text-sky-100 hover:bg-sky-500/30"
                    >
                      <FileText className="h-3.5 w-3.5" />
                      Download Markdown
                    </button>
                    <button
                      type="button"
                      onClick={handlePrint}
                      className="inline-flex items-center gap-1.5 rounded-md border border-[#324a66] bg-[#162333] px-3 py-1.5 text-xs font-semibold text-[#e6edf3] hover:bg-[#1f3147]"
                    >
                      <Printer className="h-3.5 w-3.5" />
                      Print Brief
                    </button>
                  </div>
                </div>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
};
