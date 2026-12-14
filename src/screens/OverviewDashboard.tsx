import React, { useMemo } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ClipboardCheck,
  Cpu,
  Download,
  Network,
  ShieldAlert,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { RiskScoreGauge, SeverityBadge, StatusBadge, SyncBadge } from '../components/Badges';
import { useRakshaMesh } from '../state/store';
import {
  computeComponentRisk,
  computeOverallRiskScore,
  formatRelativeTime,
  getOrgById,
} from '../utils/risk';

interface OverviewDashboardProps {
  onOpenSubmit: (componentId?: string) => void;
  onOpenSyncQueue: () => void;
}

export const OverviewDashboard: React.FC<OverviewDashboardProps> = ({
  onOpenSubmit,
  onOpenSyncQueue,
}) => {
  const {
    state,
    orgs,
    openIncident,
    openComponent,
    setActiveScreen,
    acknowledgeWarning,
    dismissBanner,
  } = useRakshaMesh();

  const overall = useMemo(
    () => computeOverallRiskScore(state.components, state.incidents),
    [state.components, state.incidents],
  );

  const componentRisks = useMemo(
    () =>
      state.components
        .map((cmp) => ({ cmp, risk: computeComponentRisk(cmp, state.incidents) }))
        .sort((a, b) => b.risk.score - a.risk.score),
    [state.components, state.incidents],
  );

  const supplierCount = orgs.filter((o) => o.role === 'supplier').length;
  const activeOrg = getOrgById(orgs, state.activeActor);

  // Perspective-specific warnings for Supplier A / B / C
  const myPendingWarnings = useMemo(() => {
    if (state.activeActor === 'cc-01') return [];
    const out: Array<{ incidentId: string; title: string; componentName: string; reason: string; severity: 'low' | 'moderate' | 'high' | 'critical' }> = [];
    for (const inc of state.incidents) {
      if (inc.status === 'resolved') continue;
      for (const w of inc.partnerWarnings) {
        if (w.supplierId === state.activeActor && w.status === 'pending') {
          const cmp = state.components.find((c) => c.id === w.componentId);
          out.push({
            incidentId: inc.id,
            title: inc.title,
            componentName: cmp ? `${cmp.name} ${cmp.version}` : w.componentId,
            reason: w.reason,
            severity: inc.severity,
          });
        }
      }
    }
    return out;
  }, [state.activeActor, state.incidents, state.components]);

  // Core hackathon demo progress steps
  const supplierACapsule = state.incidents.find(
    (inc) => inc.originOrgId === 'sup-a' && inc.componentId === 'cmp-rtos',
  );
  const demoSteps = [
    {
      label: 'Supplier A submits suspicious event',
      done: Boolean(supplierACapsule),
      cta: 'Submit Event',
      action: () => onOpenSubmit('cmp-rtos'),
    },
    {
      label: 'Redacted, signed capsule created',
      done: Boolean(supplierACapsule?.signature.verified && supplierACapsule?.redactionStatus.piiRemoved),
      cta: 'Inspect Capsule',
      action: () =>
        openIncident(supplierACapsule?.id ?? state.selectedIncidentId),
    },
    {
      label: 'Suppliers B & C warned on shared component',
      done: Boolean(
        supplierACapsule &&
          supplierACapsule.partnerWarnings.some((w) => w.supplierId === 'sup-b') &&
          supplierACapsule.partnerWarnings.some((w) => w.supplierId === 'sup-c'),
      ),
      cta: 'View Network',
      action: () => setActiveScreen('network'),
    },
    {
      label: 'Coordination centre exports structured summary',
      done: state.exportCount > 0,
      cta: 'Open Playbook',
      action: () => setActiveScreen('playbook'),
    },
  ];

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-widest text-teal-300">
            <ShieldCheck className="h-4 w-4" />
            Supply-Chain Cyber Resilience Overview
          </div>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-[#f1f5f9]">
            {activeOrg.role === 'coordination_centre'
              ? 'Coordination Centre Command View'
              : `${activeOrg.shortName} Operations — ${activeOrg.name}`}
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-[#9fb0c3]">
            Offline-first risk posture across 3 defence suppliers and 6 tracked software/firmware passports. All incident data is synthetic and redacted prior to mesh sharing.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveScreen('network')}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#304660] bg-[#142030] px-3.5 py-2 text-xs font-semibold text-[#e6edf3] transition hover:bg-[#1c2d42]"
          >
            <Network className="h-4 w-4 text-sky-400" />
            Component-Risk Graph
          </button>
          <button
            type="button"
            onClick={() => onOpenSubmit('cmp-rtos')}
            className="inline-flex items-center gap-1.5 rounded-md bg-teal-500 px-3.5 py-2 text-xs font-bold text-[#041418] transition hover:bg-teal-400"
          >
            <ShieldAlert className="h-4 w-4" />
            Submit Suspicious Event
          </button>
        </div>
      </div>

      {/* Perspective-Specific Partner Warnings */}
      {myPendingWarnings.length > 0 && (
        <div className="rounded-xl border border-orange-500/45 bg-orange-500/10 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-orange-100">
              <AlertTriangle className="h-5 w-5 text-orange-400" />
              {myPendingWarnings.length} Active Shared-Component Warning{myPendingWarnings.length === 1 ? '' : 's'} for {activeOrg.shortName}
            </div>
            <span className="text-[11px] font-medium uppercase tracking-wider text-orange-200">
              Action Required
            </span>
          </div>
          <div className="mt-3 space-y-2">
            {myPendingWarnings.map((w) => (
              <div
                key={`${w.incidentId}-${w.componentName}`}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-orange-500/30 bg-[#0d1520]/90 px-3.5 py-2.5"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <SeverityBadge severity={w.severity} />
                    <span className="font-mono text-xs font-semibold text-teal-200">{w.incidentId}</span>
                    <span className="text-xs font-medium text-[#f1f5f9]">{w.componentName}</span>
                  </div>
                  <p className="mt-1 text-xs text-[#cbd5e1]">{w.reason}</p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => openIncident(w.incidentId)}
                    className="rounded border border-[#304660] bg-[#162333] px-2.5 py-1.5 text-xs font-semibold text-[#e6edf3] hover:bg-[#1f3147]"
                  >
                    Inspect Capsule
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (state.activeActor !== 'cc-01') {
                        acknowledgeWarning(w.incidentId, state.activeActor);
                      }
                    }}
                    className="rounded bg-orange-500 px-2.5 py-1.5 text-xs font-bold text-[#190c02] hover:bg-orange-400"
                  >
                    Acknowledge
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Guided Hackathon Demo Walkthrough */}
      {!state.bannerDismissed && (
        <div className="rounded-xl border border-teal-500/30 bg-gradient-to-r from-[#0e202b] via-[#10202e] to-[#0f1722] p-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-xs font-semibold uppercase tracking-widest text-teal-300">
                Core Demo Scenario Tracker
              </h2>
              <p className="mt-0.5 text-xs text-[#b7c7d8]">
                Walk through the end-to-end RakshaMesh flow from Supplier A detection to Coordination Centre export.
              </p>
            </div>
            <button
              type="button"
              onClick={dismissBanner}
              className="rounded p-1 text-[#9fb0c3] hover:bg-[#1c2c40] hover:text-white"
              aria-label="Dismiss demo tracker"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="mt-3 grid gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
            {demoSteps.map((step, idx) => (
              <div
                key={step.label}
                className={`flex flex-col justify-between rounded-lg border p-3 ${
                  step.done
                    ? 'border-teal-500/40 bg-teal-500/10'
                    : 'border-[#26384d] bg-[#0b131d]/70'
                }`}
              >
                <div className="flex items-start gap-2">
                  <span
                    className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${
                      step.done
                        ? 'bg-teal-400 text-[#051a1d]'
                        : 'border border-[#3c5573] bg-[#162333] text-[#9fb0c3]'
                    }`}
                  >
                    {step.done ? <CheckCircle2 className="h-3.5 w-3.5" /> : idx + 1}
                  </span>
                  <span className="text-xs font-medium leading-snug text-[#e6edf3]">
                    {step.label}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={step.action}
                  className="mt-2.5 inline-flex items-center gap-1 self-start text-[11px] font-semibold text-teal-300 hover:text-teal-200"
                >
                  {step.cta}
                  <ArrowRight className="h-3 w-3" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        {/* Composite Risk Score */}
        <div className="flex items-center gap-4 rounded-xl border border-[#25364a] bg-[#101925] p-4 sm:col-span-2 xl:col-span-1">
          <RiskScoreGauge score={overall.score} tier={overall.tier} size={82} />
          <div className="min-w-0">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[#9fb0c3]">
              Risk Score
            </div>
            <div className="mt-1">
              <SeverityBadge severity={overall.tier} />
            </div>
            <p className="mt-1.5 text-[11px] leading-snug text-[#9fb0c3]">
              Dynamic graph-weighted exposure
            </p>
          </div>
        </div>

        {/* Active Incidents */}
        <button
          type="button"
          onClick={() => setActiveScreen('incidents')}
          className="group rounded-xl border border-[#25364a] bg-[#101925] p-4 text-left transition hover:border-teal-500/45"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#9fb0c3]">
              Active Incidents
            </span>
            <ShieldAlert className="h-4 w-4 text-orange-400" />
          </div>
          <div className="mt-2 font-mono text-3xl font-bold text-[#f1f5f9]">
            {overall.activeCount}
          </div>
          <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] text-[#9fb0c3]">
            <span>{overall.criticalCount} critical</span>
            <span>·</span>
            <span>{overall.highCount} high</span>
            <span>·</span>
            <span>{state.incidents.length} total</span>
          </div>
        </button>

        {/* Supplier Count */}
        <button
          type="button"
          onClick={() => setActiveScreen('network')}
          className="group rounded-xl border border-[#25364a] bg-[#101925] p-4 text-left transition hover:border-teal-500/45"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#9fb0c3]">
              Suppliers
            </span>
            <Users className="h-4 w-4 text-teal-400" />
          </div>
          <div className="mt-2 font-mono text-3xl font-bold text-[#f1f5f9]">
            {supplierCount}
          </div>
          <div className="mt-1.5 text-[11px] text-[#9fb0c3]">
            + 1 Coordination Centre · {state.isOffline ? 'Local mode' : 'Mesh synced'}
          </div>
        </button>

        {/* Component Count */}
        <button
          type="button"
          onClick={() => setActiveScreen('passports')}
          className="group rounded-xl border border-[#25364a] bg-[#101925] p-4 text-left transition hover:border-teal-500/45"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#9fb0c3]">
              Components
            </span>
            <Cpu className="h-4 w-4 text-sky-400" />
          </div>
          <div className="mt-2 font-mono text-3xl font-bold text-[#f1f5f9]">
            {state.components.length}
          </div>
          <div className="mt-1.5 text-[11px] text-[#9fb0c3]">
            {state.components.filter((c) => c.deployments.length >= 2).length} shared across partners
          </div>
        </button>

        {/* Partner Warnings / Sync */}
        <button
          type="button"
          onClick={onOpenSyncQueue}
          className="group rounded-xl border border-[#25364a] bg-[#101925] p-4 text-left transition hover:border-teal-500/45"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#9fb0c3]">
              Partner Warnings
            </span>
            <AlertTriangle className="h-4 w-4 text-amber-400" />
          </div>
          <div className="mt-2 font-mono text-3xl font-bold text-[#f1f5f9]">
            {overall.pendingWarnings}
          </div>
          <div className="mt-1.5 text-[11px] text-[#9fb0c3]">
            {state.syncQueue.length > 0
              ? `${state.syncQueue.length} offline sync item${state.syncQueue.length === 1 ? '' : 's'} queued`
              : `Last synced ${formatRelativeTime(state.lastSyncedAt)}`}
          </div>
        </button>
      </div>

      {/* Main Content Grid */}
      <div className="grid gap-5 xl:grid-cols-12">
        {/* Component Risk Distribution + Active Capsules */}
        <div className="space-y-5 xl:col-span-7">
          <section className="rounded-xl border border-[#25364a] bg-[#101925] p-5">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-[#f1f5f9]">Component Risk Exposure</h2>
                <p className="text-xs text-[#9fb0c3]">
                  Calculated from baseline criticality, shared supplier count, and active signed capsules.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveScreen('passports')}
                className="text-xs font-semibold text-teal-300 hover:text-teal-200"
              >
                All passports →
              </button>
            </div>

            <div className="mt-4 space-y-3">
              {componentRisks.map(({ cmp, risk }) => {
                const barColor =
                  risk.tier === 'critical'
                    ? 'bg-red-500'
                    : risk.tier === 'high'
                      ? 'bg-orange-500'
                      : risk.tier === 'moderate'
                        ? 'bg-amber-400'
                        : 'bg-emerald-400';

                return (
                  <button
                    key={cmp.id}
                    type="button"
                    onClick={() => openComponent(cmp.id)}
                    className="block w-full rounded-lg border border-[#1f2f42] bg-[#0b131d] p-3 text-left transition hover:border-teal-500/40 hover:bg-[#101a28]"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold text-[#f1f5f9]">{cmp.name}</span>
                        <span className="rounded bg-[#1a283a] px-1.5 py-0.5 font-mono text-[11px] text-[#cbd5e1]">
                          {cmp.version}
                        </span>
                        <span className="text-[11px] uppercase tracking-wide text-[#7d92a8]">
                          {cmp.kind}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] text-[#9fb0c3]">
                          {risk.sharedOrgCount} supplier{risk.sharedOrgCount === 1 ? '' : 's'}
                        </span>
                        <span className="font-mono text-xs font-bold text-[#f1f5f9]">
                          {risk.score}/100
                        </span>
                        <SeverityBadge severity={risk.tier} />
                      </div>
                    </div>
                    <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[#1a293a]">
                      <div
                        className={`h-full rounded-full transition-all duration-500 ${barColor}`}
                        style={{ width: `${risk.score}%` }}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          <section className="rounded-xl border border-[#25364a] bg-[#101925] p-5">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-[#f1f5f9]">Recent Incident Capsules</h2>
                <p className="text-xs text-[#9fb0c3]">
                  Redacted, cryptographically signed events across the supplier mesh.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveScreen('incidents')}
                className="text-xs font-semibold text-teal-300 hover:text-teal-200"
              >
                Open capsules →
              </button>
            </div>
            <div className="mt-3 space-y-2.5">
              {state.incidents.slice(0, 4).map((inc) => {
                const cmp = state.components.find((c) => c.id === inc.componentId);
                return (
                  <button
                    key={inc.id}
                    type="button"
                    onClick={() => openIncident(inc.id)}
                    className="flex w-full flex-col gap-2 rounded-lg border border-[#1f2f42] bg-[#0b131d] p-3.5 text-left transition hover:border-teal-500/40"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-bold text-teal-200">{inc.id}</span>
                        <SeverityBadge severity={inc.severity} />
                        <StatusBadge status={inc.status} />
                        <SyncBadge syncState={inc.syncState} />
                      </div>
                      <span className="text-[11px] text-[#9fb0c3]">
                        {formatRelativeTime(inc.updatedAt)}
                      </span>
                    </div>
                    <div className="text-sm font-medium text-[#f1f5f9]">{inc.title}</div>
                    <div className="flex flex-wrap items-center gap-3 text-[11px] text-[#9fb0c3]">
                      <span>Component: {cmp?.name ?? inc.componentId}</span>
                      <span>·</span>
                      <span>{inc.redactionStatus.redactedFieldCount} fields redacted</span>
                      <span>·</span>
                      <span>{inc.partnerWarnings.length} partner warning{inc.partnerWarnings.length === 1 ? '' : 's'}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        </div>

        {/* Recent Activity Feed */}
        <section className="flex flex-col rounded-xl border border-[#25364a] bg-[#101925] p-5 xl:col-span-5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Activity className="h-4 w-4 text-teal-400" />
              <h2 className="text-sm font-semibold text-[#f1f5f9]">Recent Mesh Activity</h2>
            </div>
            <span className="font-mono text-[11px] text-[#9fb0c3]">
              {state.activity.length} events
            </span>
          </div>
          <p className="mt-1 text-xs text-[#9fb0c3]">
            Immutable operational audit trail covering capsule signing, redaction, partner warnings, and sync events.
          </p>

          <ol className="mt-4 flex-1 space-y-2.5 overflow-y-auto pr-1">
            {state.activity.slice(0, 14).map((act) => {
              const icon =
                act.category === 'incident' ? (
                  <ShieldAlert className="h-3.5 w-3.5 text-orange-400" />
                ) : act.category === 'warning' ? (
                  <AlertTriangle className="h-3.5 w-3.5 text-amber-400" />
                ) : act.category === 'crypto' ? (
                  <ShieldCheck className="h-3.5 w-3.5 text-teal-400" />
                ) : act.category === 'playbook' ? (
                  <ClipboardCheck className="h-3.5 w-3.5 text-sky-400" />
                ) : act.category === 'export' ? (
                  <Download className="h-3.5 w-3.5 text-purple-300" />
                ) : (
                  <Activity className="h-3.5 w-3.5 text-emerald-400" />
                );

              return (
                <li
                  key={act.id}
                  className="flex gap-3 rounded-lg border border-[#1d2c3e] bg-[#0b131d] p-3"
                >
                  <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-[#25364a] bg-[#131f2d]">
                    {icon}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[#e6edf3]">{act.actor}</span>
                      <span className="shrink-0 font-mono text-[10px] text-[#7f95ad]">
                        {formatRelativeTime(act.timestamp)}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs leading-relaxed text-[#b7c7d8]">{act.message}</p>
                    {act.incidentId && (
                      <button
                        type="button"
                        onClick={() => openIncident(act.incidentId!)}
                        className="mt-1 text-[11px] font-semibold text-teal-300 hover:text-teal-200"
                      >
                        View {act.incidentId} →
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
        </section>
      </div>
    </div>
  );
};
