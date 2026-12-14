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
  X,
} from 'lucide-react';
import { SeverityBadge, StatusBadge, SyncBadge } from '../components/Badges';
import { useRakshaMesh } from '../state/store';
import type { PlaybookStageId } from '../types/domain';
import {
  buildMarkdownSummary,
  buildStructuredSummaryPayload,
  checkSummaryForLeakage,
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
    accent: 'text-teal-200 border-teal-400/40 bg-teal-500/12',
  },
  {
    id: 'isolate',
    title: '2. Isolate Asset',
    subtitle: 'Contain affected component nodes offline without disrupting safe-state services.',
    icon: Unplug,
    accent: 'text-orange-200 border-orange-400/40 bg-orange-500/12',
  },
  {
    id: 'notify',
    title: '3. Notify Partner',
    subtitle: 'Share redacted advisories with affected suppliers and confirm acknowledgement.',
    icon: BellRing,
    accent: 'text-amber-100 border-amber-400/40 bg-amber-500/12',
  },
  {
    id: 'report',
    title: '4. Prepare Report',
    subtitle: 'Validate redaction compliance and export the structured coordination summary.',
    icon: FileText,
    accent: 'text-sky-200 border-sky-400/40 bg-sky-500/12',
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
      <div className="rounded-xl border border-dashed border-[#2f455e] bg-[#101925] p-10 text-center text-sm text-[#a3b7cc]">
        No incident capsules available yet. Submit an event to launch a response playbook.
      </div>
    );
  }

  const progress = getPlaybookProgress(selected);

  const handleExportJson = () => {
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
    recordExportAudit(selected.id, 'Print', true);
    window.print();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 no-print">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-widest text-teal-300">
            <ClipboardCheck className="h-4 w-4" />
            Guided Defensive Workflow
          </div>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-[#f1f5f9]">
            Response Playbook
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-[#a3b7cc]">
            Execute and audit evidence preservation, asset isolation, partner notification, and structured summary reporting. Changes persist offline and queue automatically.
          </p>
        </div>

        <label className="block">
          <span className="block text-[10px] font-semibold uppercase tracking-wider text-[#a3b7cc]">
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
        <div className="hidden print-only mb-3 border-b border-slate-300 pb-2 text-xs font-bold uppercase tracking-wider text-slate-700">
          RakshaMesh Response Playbook Report · {selected.tlp} · Synthetic Demo Data (Unclassified)
        </div>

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
            <p className="mt-1 text-xs text-[#a3b7cc]">
              Component: {component ? `${component.name} ${component.version}` : selected.componentId} ·{' '}
              {selected.partnerWarnings.length} shared-component partner
              {selected.partnerWarnings.length === 1 ? '' : 's'} alerted
            </p>
          </div>

          <div className="min-w-[180px] text-left sm:text-right">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[#a3b7cc]">
              Playbook Completion
            </div>
            <div className="mt-1 font-mono text-2xl font-bold text-teal-200">
              {progress.percent}%{' '}
              <span className="text-xs font-normal text-[#a3b7cc]">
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

        <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {STAGES.map((stage) => {
            const steps = selected.playbook.filter((s) => s.stage === stage.id);
            const done = steps.filter((s) => s.completed).length;
            return (
              <div
                key={stage.id}
                className="flex items-center justify-between rounded-lg border border-[#1f2f42] bg-[#0b131d] px-3 py-2 text-xs"
              >
                <span className="font-medium text-[#f1f5f9]">{stage.title.replace(/^\d+\.\s/, '')}</span>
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
                  <p className="mt-0.5 text-xs leading-relaxed text-[#a3b7cc]">{stage.subtitle}</p>
                </div>
              </div>

              <div className="mt-4 space-y-3">
                {steps.map((step) => (
                  <div
                    key={step.id}
                    className={`rounded-lg border p-3.5 transition ${
                      step.completed
                        ? 'border-emerald-400/40 bg-emerald-500/10'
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
                          <CheckCircle2 className="h-5 w-5 text-emerald-300" />
                        ) : (
                          <Circle className="h-5 w-5 text-[#8ea3b8]" />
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
                          <span className="rounded bg-[#1a283a] px-1.5 py-0.5 font-mono text-[10px] text-[#dbe6f2]">
                            SLA {step.slaMinutes}m
                          </span>
                        </div>
                        <p className="mt-1 text-xs leading-relaxed text-[#c2d2e2]">
                          {step.description}
                        </p>
                        <div className="mt-2 flex flex-wrap items-center gap-3 text-[11px] text-[#94a8bd]">
                          <span>Owner: {step.ownerRole}</span>
                          {step.completedAt && (
                            <span className="font-mono text-emerald-200">
                              Done {formatUtcTime(step.completedAt)}
                            </span>
                          )}
                        </div>

                        <div className="mt-2.5 flex items-center gap-1.5 no-print">
                          <input
                            type="text"
                            value={step.note}
                            onChange={(e) => updatePlaybookNote(selected.id, step.id, e.target.value)}
                            placeholder="Add operator verification note (stored locally)…"
                            aria-label={`Operator note for ${step.title}`}
                            className="flex-1 rounded border border-[#2a3f57] bg-[#0f1824] px-2.5 py-1.5 text-[11px] text-[#f1f5f9] placeholder-[#8fa3b8]"
                          />
                          {step.note && (
                            <button
                              type="button"
                              onClick={() => updatePlaybookNote(selected.id, step.id, '')}
                              className="rounded border border-[#2a3f57] p-1.5 text-[#a3b7cc] hover:bg-[#1a283a] hover:text-white"
                              aria-label={`Clear note for ${step.title}`}
                              title="Clear note"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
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

              {stage.id === 'report' && (
                <div className="mt-4 rounded-lg border border-sky-400/40 bg-sky-500/12 p-3.5 no-print">
                  <div className="text-xs font-semibold text-sky-100">
                    Export Structured Incident Summary (Redacted · Leakage-Checked)
                  </div>
                  <p className="mt-0.5 text-[11px] text-sky-100/85">
                    Exports run an automated check verifying no raw internal fields appear before recording the audit log and checking off step 4.2.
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
                      className="inline-flex items-center gap-1.5 rounded-md border border-[#324a66] bg-[#162333] px-3 py-1.5 text-xs font-semibold text-[#f1f5f9] hover:bg-[#1f3147]"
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
