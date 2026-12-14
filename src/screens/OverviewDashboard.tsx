import React, { useMemo } from 'react';
import {
  Activity,
  AlertOctagon,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Cpu,
  Download,
  Network,
  ShieldAlert,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { MeterBar, RiskScoreGauge, SeverityBadge, StatusBadge, SyncBadge } from '../components/Badges';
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

  const syncSummary = useMemo(() => {
    const synced = state.incidents.filter((i) => i.syncState === 'synced').length;
    const pending = state.syncQueue.filter((q) => q.status === 'pending' || q.status === 'syncing').length;
    const failed = state.syncQueue.filter((q) => q.status === 'failed').length;
    return { synced, pending, failed };
  }, [state.incidents, state.syncQueue]);

  const supplierCount = orgs.filter((o) => o.role === 'supplier').length;
  const activeOrg = getOrgById(orgs, state.activeActor);

  const myPendingWarnings = useMemo(() => {
    if (state.activeActor === 'cc-01') return [];
    const out: Array<{
      incidentId: string;
      title: string;
      componentName: string;
      reason: string;
      severity: 'low' | 'moderate' | 'high' | 'critical';
    }> = [];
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
      action: () => openIncident(supplierACapsule?.id ?? state.selectedIncidentId),
    },
    {
      label: 'Suppliers B & C alerted on shared component',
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
          <p className="mt-1 max-w-2xl text-sm text-[#a3b7cc]">
            Offline-first risk posture across 3 defence suppliers and {state.components.length} software/firmware passports. All incident data is synthetic and redacted prior to mesh sharing.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveScreen('network')}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#304660] bg-[#142030] px-3.5 py-2 text-xs font-semibold text-[#f1f5f9] transition hover:bg-[#1c2d42]"
          >
            <Network className="h-4 w-4 text-sky-300" />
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
        <div className="rounded-xl border border-orange-400/45 bg-orange-500/12 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-orange-100">
              <AlertTriangle className="h-5 w-5 text-orange-300" />
              {myPendingWarnings.length} Active Shared-Component Alert
              {myPendingWarnings.length === 1 ? '' : 's'} for {activeOrg.shortName}
            </div>
            <span className="text-[11px] font-semibold uppercase tracking-wider text-orange-200">
              Action Required
            </span>
          </div>
          <div className="mt-3 space-y-2">
            {myPendingWarnings.map((w) => (
              <div
                key={`${w.incidentId}-${w.componentName}`}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-orange-400/35 bg-[#0d1520]/90 px-3.5 py-2.5"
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
                    className="rounded border border-[#304660] bg-[#162333] px-2.5 py-1.5 text-xs font-semibold text-[#f1f5f9] hover:bg-[#1f3147]"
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
                    className="rounded bg-orange-400 px-2.5 py-1.5 text-xs font-bold text-[#1a0b01] hover:bg-orange-300"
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
        <div className="rounded-xl border border-teal-400/35 bg-gradient-to-r from-[#0e202b] via-[#10202e] to-[#0f1722] p-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-xs font-semibold uppercase tracking-widest text-teal-300">
                Core Demo Scenario Tracker
              </h2>
              <p className="mt-0.5 text-xs text-[#c2d2e2]">
                Follow the end-to-end RakshaMesh flow from Supplier A detection to Coordination Centre export.
              </p>
            </div>
            <button
              type="button"
              onClick={dismissBanner}
              className="rounded p-1 text-[#a3b7cc] hover:bg-[#1c2c40] hover:text-white"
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
                    ? 'border-teal-400/45 bg-teal-500/12'
                    : 'border-[#26384d] bg-[#0b131d]/75'
                }`}
              >
                <div className="flex items-start gap-2">
                  <span
                    className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${
                      step.done
                        ? 'bg-teal-400 text-[#051a1d]'
                        : 'border border-[#435e7e] bg-[#162333] text-[#cbd5e1]'
                    }`}
                  >
                    {step.done ? <CheckCircle2 className="h-3.5 w-3.5" /> : idx + 1}
                  </span>
                  <span className="text-xs font-medium leading-snug text-[#f1f5f9]">
                    {step.label}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={step.action}
                  className="mt-2.5 inline-flex items-center gap-1 self-start text-[11px] font-semibold text-teal-200 hover:text-white"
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
        <div className="flex items-center gap-4 rounded-xl border border-[#25364a] bg-[#101925] p-4 sm:col-span-2 xl:col-span-1">
          <RiskScoreGauge score={overall.score} tier={overall.tier} size={82} />
          <div className="min-w-0">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[#a3b7cc]">
              Risk Score
            </div>
            <div className="mt-1">
              <SeverityBadge severity={overall.tier} />
            </div>
            <p className="mt-1.5 text-[11px] leading-snug text-[#a3b7cc]">
              Graph-weighted exposure
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setActiveScreen('incidents')}
          className="rounded-xl border border-[#25364a] bg-[#101925] p-4 text-left transition hover:border-teal-400/50"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#a3b7cc]">
              Active Incidents
            </span>
            <ShieldAlert className="h-4 w-4 text-orange-300" />
          </div>
          <div className="mt-2 font-mono text-3xl font-bold text-[#f1f5f9]">
            {overall.activeCount}
          </div>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[#a3b7cc]">
            <span>{overall.criticalCount} critical</span>
            <span>·</span>
            <span>{overall.highCount} high</span>
            <span>·</span>
            <span>{state.incidents.length} total</span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setActiveScreen('network')}
          className="rounded-xl border border-[#25364a] bg-[#101925] p-4 text-left transition hover:border-teal-400/50"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#a3b7cc]">
              Suppliers
            </span>
            <Users className="h-4 w-4 text-teal-300" />
          </div>
          <div className="mt-2 font-mono text-3xl font-bold text-[#f1f5f9]">
            {supplierCount}
          </div>
          <div className="mt-1.5 text-[11px] text-[#a3b7cc]">
            + 1 Coord Centre · {state.isOffline ? 'Air-gapped' : 'Online'}
          </div>
        </button>

        <button
          type="button"
          onClick={() => setActiveScreen('passports')}
          className="rounded-xl border border-[#25364a] bg-[#101925] p-4 text-left transition hover:border-teal-400/50"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#a3b7cc]">
              Components
            </span>
            <Cpu className="h-4 w-4 text-sky-300" />
          </div>
          <div className="mt-2 font-mono text-3xl font-bold text-[#f1f5f9]">
            {state.components.length}
          </div>
          <div className="mt-1.5 text-[11px] text-[#a3b7cc]">
            {state.components.filter((c) => c.deployments.length >= 2).length} shared across partners
          </div>
        </button>

        <button
          type="button"
          onClick={onOpenSyncQueue}
          className="rounded-xl border border-[#25364a] bg-[#101925] p-4 text-left transition hover:border-teal-400/50"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#a3b7cc]">
              Partner Alerts
            </span>
            <AlertTriangle className="h-4 w-4 text-amber-300" />
          </div>
          <div className="mt-2 font-mono text-3xl font-bold text-[#f1f5f9]">
            {overall.pendingWarnings}
          </div>
          <div className="mt-1.5 text-[11px] text-[#a3b7cc]">
            {syncSummary.failed > 0
              ? `${syncSummary.failed} failed sync · ${syncSummary.pending} pending`
              : syncSummary.pending > 0
                ? `${syncSummary.pending} pending sync`
                : `Synced ${formatRelativeTime(state.lastSyncedAt)}`}
          </div>
        </button>
      </div>

      {/* Sync Health & Hardened Security Strip */}
      <div className="grid gap-3 xl:grid-cols-12">
        <button
          type="button"
          onClick={onOpenSyncQueue}
          className="flex w-full flex-wrap items-center justify-between gap-3 rounded-xl border border-[#25364a] bg-[#101925] px-4 py-3 text-left transition hover:border-teal-400/45 xl:col-span-7"
        >
          <div className="flex flex-wrap items-center gap-2.5 text-xs">
            <span className="font-semibold uppercase tracking-wider text-[#a3b7cc]">
              Sync State
            </span>
            <span className="inline-flex items-center gap-1.5 rounded border border-teal-400/35 bg-teal-500/12 px-2 py-0.5 font-mono text-[11px] font-semibold text-teal-100">
              <CheckCircle2 className="h-3.5 w-3.5 text-teal-300" />
              {syncSummary.synced} Synced
            </span>
            <span className="inline-flex items-center gap-1.5 rounded border border-amber-400/40 bg-amber-500/12 px-2 py-0.5 font-mono text-[11px] font-semibold text-amber-100">
              <Clock className="h-3.5 w-3.5 text-amber-300" />
              {syncSummary.pending} Pending
            </span>
            <span
              className={`inline-flex items-center gap-1.5 rounded border px-2 py-0.5 font-mono text-[11px] font-semibold ${
                syncSummary.failed > 0
                  ? 'border-red-400/50 bg-red-500/18 text-red-100'
                  : 'border-[#2c4057] bg-[#0b131d] text-[#a3b7cc]'
              }`}
            >
              <AlertOctagon className={`h-3.5 w-3.5 ${syncSummary.failed > 0 ? 'text-red-300' : 'text-[#8ea3b8]'}`} />
              {syncSummary.failed} Failed
            </span>
          </div>
          <span className="text-xs font-semibold text-teal-200">
            Outbox →
          </span>
        </button>

        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-emerald-400/30 bg-emerald-500/8 px-4 py-3 text-[11px] text-emerald-100 xl:col-span-5">
          <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-300" />
          <span className="font-semibold">Hardened:</span>
          <span className="rounded bg-[#0d1d1c] px-1.5 py-0.5 font-mono">AES-256-GCM Vault</span>
          <span className="rounded bg-[#0d1d1c] px-1.5 py-0.5 font-mono">ECDH Envelopes</span>
          <span className="rounded bg-[#0d1d1c] px-1.5 py-0.5 font-mono">Strict CSP</span>
          <span className="rounded bg-[#0d1d1c] px-1.5 py-0.5 font-mono">SQLite RBAC</span>
        </div>
      </div>

      {/* Main Content Grid */}
      <div className="grid gap-5 xl:grid-cols-12">
        <div className="space-y-5 xl:col-span-7">
          <section className="rounded-xl border border-[#25364a] bg-[#101925] p-5">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-[#f1f5f9]">Component Risk Exposure</h2>
                <p className="text-xs text-[#a3b7cc]">
                  Calculated from baseline criticality, shared supplier count, and active signed capsules.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveScreen('passports')}
                className="text-xs font-semibold text-teal-200 hover:text-white"
              >
                All passports →
              </button>
            </div>

            <div className="mt-4 space-y-3">
              {componentRisks.map(({ cmp, risk }) => {
                const fillHex =
                  risk.tier === 'critical'
                    ? '#f87171'
                    : risk.tier === 'high'
                      ? '#fb923c'
                      : risk.tier === 'moderate'
                        ? '#fcd34d'
                        : '#34d399';

                return (
                  <button
                    key={cmp.id}
                    type="button"
                    onClick={() => openComponent(cmp.id)}
                    className="block w-full rounded-lg border border-[#213245] bg-[#0b131d] p-3 text-left transition hover:border-teal-400/45 hover:bg-[#101a28]"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-[#f1f5f9]">{cmp.name}</span>
                        <span className="rounded bg-[#1a283a] px-1.5 py-0.5 font-mono text-[11px] text-[#dbe6f2]">
                          {cmp.version}
                        </span>
                        <span className="text-[11px] uppercase tracking-wide text-[#94a8bd]">
                          {cmp.kind}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] text-[#a3b7cc]">
                          {risk.sharedOrgCount} supplier{risk.sharedOrgCount === 1 ? '' : 's'}
                        </span>
                        <span className="font-mono text-xs font-bold text-[#f1f5f9]">
                          {risk.score}/100
                        </span>
                        <SeverityBadge severity={risk.tier} />
                      </div>
                    </div>
                    <div className="mt-2">
                      <MeterBar value={risk.score} fillHex={fillHex} label={`${cmp.name} risk ${risk.score} out of 100`} />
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
                <p className="text-xs text-[#a3b7cc]">
                  Redacted, cryptographically signed events across the supplier mesh.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveScreen('incidents')}
                className="text-xs font-semibold text-teal-200 hover:text-white"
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
                    className="flex w-full flex-col gap-2 rounded-lg border border-[#213245] bg-[#0b131d] p-3.5 text-left transition hover:border-teal-400/45"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-bold text-teal-200">{inc.id}</span>
                        <SeverityBadge severity={inc.severity} />
                        <StatusBadge status={inc.status} />
                        <SyncBadge syncState={inc.syncState} />
                      </div>
                      <span className="text-[11px] text-[#a3b7cc]">
                        {formatRelativeTime(inc.updatedAt)}
                      </span>
                    </div>
                    <div className="text-sm font-medium text-[#f1f5f9]">{inc.title}</div>
                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#a3b7cc]">
                      <span>{cmp?.name ?? inc.componentId}</span>
                      <span>·</span>
                      <span>{inc.redactionStatus.redactedFieldCount} fields redacted</span>
                      <span>·</span>
                      <span>
                        {inc.partnerWarnings.length} partner alert{inc.partnerWarnings.length === 1 ? '' : 's'}
                      </span>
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
              <Activity className="h-4 w-4 text-teal-300" />
              <h2 className="text-sm font-semibold text-[#f1f5f9]">Recent Mesh Activity</h2>
            </div>
            <span className="font-mono text-[11px] text-[#a3b7cc]">
              {state.activity.length} events
            </span>
          </div>
          <p className="mt-1 text-xs text-[#a3b7cc]">
            Audit log of capsule signing, redaction, partner alerts, and sync reconciliation.
          </p>

          <ol className="mt-4 max-h-[560px] flex-1 space-y-2.5 overflow-y-auto pr-1">
            {state.activity.slice(0, 16).map((act) => {
              const icon =
                act.category === 'incident' ? (
                  <ShieldAlert className="h-3.5 w-3.5 text-orange-300" />
                ) : act.category === 'warning' ? (
                  <AlertTriangle className="h-3.5 w-3.5 text-amber-300" />
                ) : act.category === 'crypto' ? (
                  <ShieldCheck className="h-3.5 w-3.5 text-teal-300" />
                ) : act.category === 'playbook' ? (
                  <ClipboardCheck className="h-3.5 w-3.5 text-sky-300" />
                ) : act.category === 'export' ? (
                  <Download className="h-3.5 w-3.5 text-purple-200" />
                ) : (
                  <Activity className="h-3.5 w-3.5 text-emerald-300" />
                );

              return (
                <li
                  key={act.id}
                  className="flex gap-3 rounded-lg border border-[#1f2f42] bg-[#0b131d] p-3"
                >
                  <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-[#2a3f57] bg-[#131f2d]">
                    {icon}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[#f1f5f9]">{act.actor}</span>
                      <span className="shrink-0 font-mono text-[10px] text-[#94a8bd]">
                        {formatRelativeTime(act.timestamp)}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs leading-relaxed text-[#c2d2e2]">{act.message}</p>
                    {act.incidentId && (
                      <button
                        type="button"
                        onClick={() => openIncident(act.incidentId!)}
                        className="mt-1 text-[11px] font-semibold text-teal-200 hover:text-white"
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
