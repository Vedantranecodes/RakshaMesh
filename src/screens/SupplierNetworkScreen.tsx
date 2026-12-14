import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Cpu,
  ExternalLink,
  Network,
  ShieldCheck,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { SeverityBadge } from '../components/Badges';
import { useRakshaMesh } from '../state/store';
import type { OrgId, RiskTier, SupplierId } from '../types/domain';
import { computeComponentRisk, getOrgById } from '../utils/risk';

interface SupplierNetworkScreenProps {
  onOpenSubmit: (componentId?: string) => void;
}

type Selection =
  | { type: 'org'; id: OrgId }
  | { type: 'component'; id: string };

const TIER_STROKE: Record<RiskTier, string> = {
  critical: '#f87171',
  high: '#fb923c',
  moderate: '#fbbf24',
  low: '#34d399',
};

const TIER_FILL: Record<RiskTier, string> = {
  critical: 'rgba(239, 68, 68, 0.14)',
  high: 'rgba(249, 115, 22, 0.13)',
  moderate: 'rgba(245, 158, 11, 0.11)',
  low: 'rgba(16, 185, 129, 0.10)',
};

export const SupplierNetworkScreen: React.FC<SupplierNetworkScreenProps> = ({ onOpenSubmit }) => {
  const { state, orgs, openComponent, openIncident } = useRakshaMesh();
  const [sharedOnly, setSharedOnly] = useState(false);
  const [selection, setSelection] = useState<Selection>({ type: 'component', id: 'cmp-rtos' });

  const suppliers = useMemo(() => orgs.filter((o) => o.role === 'supplier'), [orgs]);
  const ccOrg = orgs[0];

  const componentMeta = useMemo(
    () =>
      state.components.map((cmp) => ({
        cmp,
        risk: computeComponentRisk(cmp, state.incidents),
        activeIncidents: state.incidents.filter(
          (i) => i.componentId === cmp.id && i.status !== 'resolved',
        ),
      })),
    [state.components, state.incidents],
  );

  const visibleComponents = useMemo(
    () => (sharedOnly ? componentMeta.filter((m) => m.cmp.deployments.length >= 2) : componentMeta),
    [componentMeta, sharedOnly],
  );

  const ccPos = { x: 480, y: 66 };
  const supplierPositions: Record<SupplierId, { x: number; y: number }> = {
    'sup-a': { x: 190, y: 196 },
    'sup-b': { x: 480, y: 196 },
    'sup-c': { x: 770, y: 196 },
  };

  const componentPositions = useMemo(() => {
    const map: Record<string, { x: number; y: number }> = {};
    const count = visibleComponents.length;
    const margin = 82;
    const usable = 960 - margin * 2;
    visibleComponents.forEach((m, idx) => {
      const x = count === 1 ? 480 : margin + (usable * idx) / (count - 1);
      const y = idx % 2 === 0 ? 378 : 434;
      map[m.cmp.id] = { x, y };
    });
    return map;
  }, [visibleComponents]);

  const isEdgeHighlighted = (supplierId: SupplierId, componentId: string): boolean => {
    if (selection.type === 'org') {
      if (selection.id === 'cc-01') return true;
      return selection.id === supplierId;
    }
    return selection.id === componentId;
  };

  const handleNodeKey = (e: React.KeyboardEvent, next: Selection) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      setSelection(next);
    }
  };

  const selectedComponent =
    selection.type === 'component'
      ? componentMeta.find((m) => m.cmp.id === selection.id)
      : undefined;

  const selectedOrg =
    selection.type === 'org' ? getOrgById(orgs, selection.id) : undefined;

  const failedQueueCount = state.syncQueue.filter((q) => q.status === 'failed').length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-widest text-sky-300">
            <Network className="h-4 w-4" />
            Component-Risk Graph
          </div>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-[#f1f5f9]">
            Supplier Network & Shared Exposure Map
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-[#a3b7cc]">
            Interactive topology showing the 3 defence suppliers, the Coordination Centre hub, and shared software/firmware components. Click or press Enter on any node to trace blast radius.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            aria-pressed={sharedOnly}
            onClick={() => {
              const next = !sharedOnly;
              setSharedOnly(next);
              if (
                next &&
                selection.type === 'component' &&
                (componentMeta.find((m) => m.cmp.id === selection.id)?.cmp.deployments.length ?? 0) < 2
              ) {
                setSelection({ type: 'component', id: 'cmp-rtos' });
              }
            }}
            className={`rounded-md border px-3 py-1.5 text-xs font-semibold transition ${
              sharedOnly
                ? 'border-teal-400/60 bg-teal-500/20 text-teal-100'
                : 'border-[#304660] bg-[#142030] text-[#dbe6f2] hover:bg-[#1c2d42]'
            }`}
          >
            {sharedOnly ? 'Showing Shared Components Only' : 'Filter: Shared Components Only'}
          </button>
          <button
            type="button"
            onClick={() => onOpenSubmit(selectedComponent?.cmp.id ?? 'cmp-rtos')}
            className="rounded-md bg-teal-500 px-3 py-1.5 text-xs font-bold text-[#041418] hover:bg-teal-400"
          >
            Simulate Event on Selected
          </button>
        </div>
      </div>

      {/* Main Graph + Inspector */}
      <div className="grid gap-5 xl:grid-cols-12">
        <div className="overflow-hidden rounded-xl border border-[#25364a] bg-[#0b131c] xl:col-span-8">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1f2f42] bg-[#0f1824] px-4 py-2.5 text-xs">
            <div className="flex flex-wrap items-center gap-4 text-[#cbd5e1]">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-red-400" /> Critical
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-orange-400" /> High
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-amber-300" /> Moderate
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" /> Low
              </span>
            </div>
            <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-[#a3b7cc]">
              {state.isOffline ? (
                <>
                  <WifiOff className="h-3.5 w-3.5 text-amber-300" /> Air-gapped (queued local)
                </>
              ) : failedQueueCount > 0 ? (
                <>
                  <AlertTriangle className="h-3.5 w-3.5 text-red-400" /> {failedQueueCount} relay retry pending
                </>
              ) : (
                <>
                  <Wifi className="h-3.5 w-3.5 text-teal-300" /> Encrypted mesh synced
                </>
              )}
            </span>
          </div>

          <div className="tactical-grid relative w-full overflow-x-auto p-2">
            <svg
              viewBox="0 0 960 505"
              className="h-auto w-full min-w-[700px]"
              role="img"
              aria-label="Supplier network and component risk graph"
            >
              <text x="20" y="34" fill="#94a8bd" fontSize="11" fontWeight="600" letterSpacing="1.4">
                COORDINATION HUB
              </text>
              <text x="20" y="162" fill="#94a8bd" fontSize="11" fontWeight="600" letterSpacing="1.4">
                DEFENCE SUPPLIERS (3)
              </text>
              <text x="20" y="324" fill="#94a8bd" fontSize="11" fontWeight="600" letterSpacing="1.4">
                SOFTWARE & FIRMWARE PASSPORTS ({visibleComponents.length})
              </text>

              {/* Edges: CC <-> Suppliers */}
              {suppliers.map((sup) => {
                const pos = supplierPositions[sup.id as SupplierId];
                const hasFailedForSup = state.syncQueue.some(
                  (q) => q.originOrgId === sup.id && q.status === 'failed',
                );
                const hasPendingForSup = state.syncQueue.some(
                  (q) => q.originOrgId === sup.id && q.status === 'pending',
                );
                const highlighted =
                  selection.type === 'org' && (selection.id === 'cc-01' || selection.id === sup.id);
                const edgeColor = hasFailedForSup
                  ? '#f87171'
                  : state.isOffline || hasPendingForSup
                    ? '#fbbf24'
                    : '#2dd4bf';
                const dashed = state.isOffline || hasPendingForSup || hasFailedForSup;
                return (
                  <g key={`cc-${sup.id}`}>
                    <line
                      x1={ccPos.x}
                      y1={ccPos.y + 30}
                      x2={pos.x}
                      y2={pos.y - 32}
                      stroke={edgeColor}
                      strokeOpacity={highlighted ? 0.95 : 0.45}
                      strokeWidth={highlighted ? 2.6 : 1.8}
                      strokeDasharray={dashed ? '6 5' : 'none'}
                      className={state.isOffline ? '' : 'edge-flow'}
                    />
                  </g>
                );
              })}

              {/* Edges: Suppliers <-> Components */}
              {visibleComponents.map(({ cmp, risk, activeIncidents }) => {
                const cPos = componentPositions[cmp.id];
                const hasActive = activeIncidents.length > 0;
                return cmp.deployments.map((dep) => {
                  const sPos = supplierPositions[dep.supplierId];
                  const active = isEdgeHighlighted(dep.supplierId, cmp.id);
                  const stroke = hasActive ? TIER_STROKE[risk.tier] : '#4d6887';
                  return (
                    <path
                      key={`${dep.supplierId}-${cmp.id}`}
                      d={`M ${sPos.x} ${sPos.y + 34} C ${sPos.x} ${(sPos.y + cPos.y) / 2}, ${cPos.x} ${(sPos.y + cPos.y) / 2}, ${cPos.x} ${cPos.y - 28}`}
                      fill="none"
                      stroke={stroke}
                      strokeWidth={active ? (hasActive ? 2.9 : 2.1) : 1.15}
                      strokeOpacity={active ? (hasActive ? 0.95 : 0.78) : 0.24}
                      strokeDasharray={hasActive ? '7 4' : 'none'}
                      className={hasActive && active ? 'edge-flow' : ''}
                    />
                  );
                });
              })}

              {/* Coordination Centre Node */}
              <g
                onClick={() => setSelection({ type: 'org', id: 'cc-01' })}
                onKeyDown={(e) => handleNodeKey(e, { type: 'org', id: 'cc-01' })}
                className="cursor-pointer focus:outline-none"
                role="button"
                tabIndex={0}
                aria-pressed={selection.type === 'org' && selection.id === 'cc-01'}
                aria-label="Select Coordination Centre"
              >
                <rect
                  x={ccPos.x - 154}
                  y={ccPos.y - 28}
                  width="308"
                  height="58"
                  rx="10"
                  fill="#0e2230"
                  stroke={selection.type === 'org' && selection.id === 'cc-01' ? '#38bdf8' : '#2a5673'}
                  strokeWidth={selection.type === 'org' && selection.id === 'cc-01' ? 2.8 : 1.6}
                />
                <text x={ccPos.x} y={ccPos.y - 4} textAnchor="middle" fill="#e0f2fe" fontSize="13" fontWeight="700">
                  {ccOrg.code} · Coordination Centre
                </text>
                <text x={ccPos.x} y={ccPos.y + 15} textAnchor="middle" fill="#7dd3fc" fontSize="10.5">
                  Redacted Graph Correlator & Export Hub
                </text>
              </g>

              {/* Supplier Nodes */}
              {suppliers.map((sup) => {
                const sid = sup.id as SupplierId;
                const pos = supplierPositions[sid];
                const isSelected = selection.type === 'org' && selection.id === sid;
                const pendingCount = state.incidents.reduce(
                  (sum, inc) =>
                    inc.status === 'resolved'
                      ? sum
                      : sum + inc.partnerWarnings.filter((w) => w.supplierId === sid && w.status === 'pending').length,
                  0,
                );
                const sharedCount = state.components.filter((c) =>
                  c.deployments.some((d) => d.supplierId === sid),
                ).length;

                return (
                  <g
                    key={sup.id}
                    onClick={() => setSelection({ type: 'org', id: sid })}
                    onKeyDown={(e) => handleNodeKey(e, { type: 'org', id: sid })}
                    className="cursor-pointer focus:outline-none"
                    role="button"
                    tabIndex={0}
                    aria-pressed={isSelected}
                    aria-label={`Select ${sup.name}`}
                  >
                    {pendingCount > 0 && (
                      <rect
                        x={pos.x - 108}
                        y={pos.y - 36}
                        width="216"
                        height="74"
                        rx="12"
                        fill="none"
                        stroke="#fb923c"
                        strokeWidth="1.5"
                        className="mesh-pulse-ring"
                      />
                    )}
                    <rect
                      x={pos.x - 102}
                      y={pos.y - 31}
                      width="204"
                      height="64"
                      rx="10"
                      fill="#121e2d"
                      stroke={isSelected ? '#2dd4bf' : pendingCount > 0 ? '#f97316' : '#314965'}
                      strokeWidth={isSelected ? 2.8 : 1.7}
                    />
                    <circle cx={pos.x - 82} cy={pos.y - 10} r="5" fill={sup.accent} />
                    <text x={pos.x - 70} y={pos.y - 6} fill="#f1f5f9" fontSize="12.5" fontWeight="700">
                      {sup.shortName} ({sup.code})
                    </text>
                    <text x={pos.x} y={pos.y + 11} textAnchor="middle" fill="#cbd5e1" fontSize="10.5">
                      {sup.name}
                    </text>
                    <text x={pos.x} y={pos.y + 25} textAnchor="middle" fill={pendingCount > 0 ? '#fdba74' : '#94a8bd'} fontSize="10" fontWeight="600">
                      {sharedCount} components · {pendingCount > 0 ? `${pendingCount} pending alert${pendingCount === 1 ? '' : 's'}` : 'Nominal'}
                    </text>
                  </g>
                );
              })}

              {/* Component Nodes */}
              {visibleComponents.map(({ cmp, risk, activeIncidents }) => {
                const pos = componentPositions[cmp.id];
                const isSelected = selection.type === 'component' && selection.id === cmp.id;
                const hasCritical = activeIncidents.some((i) => i.severity === 'critical');
                const stroke = TIER_STROKE[risk.tier];
                return (
                  <g
                    key={cmp.id}
                    onClick={() => setSelection({ type: 'component', id: cmp.id })}
                    onKeyDown={(e) => handleNodeKey(e, { type: 'component', id: cmp.id })}
                    className="cursor-pointer focus:outline-none"
                    role="button"
                    tabIndex={0}
                    aria-pressed={isSelected}
                    aria-label={`Select component ${cmp.name}`}
                  >
                    {hasCritical && (
                      <rect
                        x={pos.x - 63}
                        y={pos.y - 31}
                        width="126"
                        height="62"
                        rx="10"
                        fill="none"
                        stroke="#f87171"
                        strokeWidth="1.6"
                        className="mesh-pulse-ring"
                      />
                    )}
                    <rect
                      x={pos.x - 59}
                      y={pos.y - 27}
                      width="118"
                      height="54"
                      rx="8"
                      fill={isSelected ? '#172738' : '#0f1824'}
                      stroke={stroke}
                      strokeWidth={isSelected ? 2.8 : 1.5}
                    />
                    <rect
                      x={pos.x - 59}
                      y={pos.y - 27}
                      width="118"
                      height="54"
                      rx="8"
                      fill={TIER_FILL[risk.tier]}
                    />
                    <text x={pos.x} y={pos.y - 6} textAnchor="middle" fill="#f1f5f9" fontSize="10" fontWeight="700">
                      {cmp.name.length > 16 ? `${cmp.name.slice(0, 15)}…` : cmp.name}
                    </text>
                    <text x={pos.x} y={pos.y + 8} textAnchor="middle" fill="#e2e8f0" fontSize="9.5" fontFamily="monospace">
                      {cmp.version} · Risk {risk.score}
                    </text>
                    <text x={pos.x} y={pos.y + 20} textAnchor="middle" fill={activeIncidents.length > 0 ? stroke : '#94a8bd'} fontSize="9" fontWeight="600">
                      {cmp.deployments.length} org{cmp.deployments.length === 1 ? '' : 's'}
                      {activeIncidents.length > 0 ? ` · ${activeIncidents.length} active` : ''}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
        </div>

        {/* Side Inspector Panel */}
        <aside className="rounded-xl border border-[#25364a] bg-[#101925] p-5 xl:col-span-4">
          {selectedComponent ? (
            <div className="space-y-4">
              <div>
                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-sky-300">
                  <Cpu className="h-3.5 w-3.5" />
                  Component Node
                </span>
                <h2 className="mt-1 text-lg font-bold text-[#f1f5f9]">
                  {selectedComponent.cmp.name}
                </h2>
                <div className="mt-1 flex flex-wrap items-center gap-2">
                  <span className="rounded bg-[#1a283a] px-2 py-0.5 font-mono text-xs text-[#e2e8f0]">
                    {selectedComponent.cmp.version}
                  </span>
                  <SeverityBadge severity={selectedComponent.risk.tier} label={`Risk ${selectedComponent.risk.score}`} />
                </div>
              </div>

              <p className="text-xs leading-relaxed text-[#cbd5e1]">
                {selectedComponent.cmp.description}
              </p>

              <div className="rounded-lg border border-[#213245] bg-[#0b131d] p-3">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-[#a3b7cc]">
                  Shared Blast Radius ({selectedComponent.cmp.deployments.length} Suppliers)
                </div>
                <ul className="mt-2 space-y-2">
                  {selectedComponent.cmp.deployments.map((d) => {
                    const org = getOrgById(orgs, d.supplierId);
                    return (
                      <li key={d.supplierId} className="flex items-center justify-between gap-2 text-xs">
                        <div>
                          <div className="font-semibold text-[#f1f5f9]">
                            {org.shortName} · {org.name}
                          </div>
                          <div className="text-[11px] text-[#a3b7cc]">{d.environment}</div>
                        </div>
                        <span className="rounded bg-[#182738] px-2 py-0.5 font-mono text-[11px] text-teal-200">
                          {d.unitCount} units
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </div>

              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wider text-[#a3b7cc]">
                  Linked Active Incidents ({selectedComponent.activeIncidents.length})
                </div>
                {selectedComponent.activeIncidents.length === 0 ? (
                  <div className="mt-2 flex items-center gap-2 rounded-lg border border-emerald-400/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-100">
                    <ShieldCheck className="h-4 w-4 text-emerald-300" />
                    No active incidents linked to this component.
                  </div>
                ) : (
                  <div className="mt-2 space-y-2">
                    {selectedComponent.activeIncidents.map((inc) => (
                      <button
                        key={inc.id}
                        type="button"
                        onClick={() => openIncident(inc.id)}
                        className="w-full rounded-lg border border-orange-400/40 bg-orange-500/10 p-2.5 text-left hover:bg-orange-500/15"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-xs font-bold text-orange-100">{inc.id}</span>
                          <SeverityBadge severity={inc.severity} />
                        </div>
                        <p className="mt-1 text-xs text-[#f1f5f9]">{inc.title}</p>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => openComponent(selectedComponent.cmp.id)}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-md border border-[#304660] bg-[#162333] px-3 py-2 text-xs font-semibold text-[#f1f5f9] hover:bg-[#1f3147]"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  Open Passport
                </button>
                <button
                  type="button"
                  onClick={() => onOpenSubmit(selectedComponent.cmp.id)}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-md bg-teal-500 px-3 py-2 text-xs font-bold text-[#041418] hover:bg-teal-400"
                >
                  Report Event
                </button>
              </div>
            </div>
          ) : selectedOrg ? (
            <div className="space-y-4">
              <div>
                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-teal-300">
                  <Building2 className="h-3.5 w-3.5" />
                  {selectedOrg.role === 'coordination_centre' ? 'Coordination Centre' : 'Defence Supplier Node'}
                </span>
                <h2 className="mt-1 text-lg font-bold text-[#f1f5f9]">{selectedOrg.name}</h2>
                <p className="text-xs text-[#a3b7cc]">
                  {selectedOrg.code} · {selectedOrg.sector} · {selectedOrg.tier}
                </p>
              </div>

              <div className="space-y-2 rounded-lg border border-[#213245] bg-[#0b131d] p-3 text-xs">
                <div className="flex justify-between gap-2">
                  <span className="text-[#a3b7cc]">Signing / Verify Key</span>
                  <span className="font-mono text-teal-200">{selectedOrg.keyId}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-[#a3b7cc]">Sector Zone</span>
                  <span className="text-[#f1f5f9]">{selectedOrg.location}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-[#a3b7cc]">Transport State</span>
                  <span className={state.isOffline ? 'font-semibold text-amber-300' : 'font-semibold text-teal-300'}>
                    {state.isOffline ? 'Air-Gapped (Pending)' : 'Online Mesh Synced'}
                  </span>
                </div>
              </div>

              {selectedOrg.role === 'supplier' ? (
                <div>
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-[#a3b7cc]">
                    Deployed Components
                  </div>
                  <ul className="mt-2 space-y-1.5">
                    {componentMeta
                      .filter((m) => m.cmp.deployments.some((d) => d.supplierId === selectedOrg.id))
                      .map(({ cmp, risk }) => (
                        <li key={cmp.id}>
                          <button
                            type="button"
                            onClick={() => setSelection({ type: 'component', id: cmp.id })}
                            className="flex w-full items-center justify-between rounded-md border border-[#213245] bg-[#0b131d] px-3 py-2 text-left text-xs hover:border-teal-400/45"
                          >
                            <span className="font-medium text-[#f1f5f9]">
                              {cmp.name} <span className="font-mono text-[#a3b7cc]">{cmp.version}</span>
                            </span>
                            <SeverityBadge severity={risk.tier} label={`${risk.score}`} />
                          </button>
                        </li>
                      ))}
                  </ul>
                </div>
              ) : (
                <div className="rounded-lg border border-sky-400/35 bg-sky-500/10 p-3 text-xs leading-relaxed text-sky-100">
                  The Coordination Centre only receives <strong>redacted, signed capsules</strong> and component-level SBOM hashes — never internal asset tags, management IPs, or operator badges.
                </div>
              )}
            </div>
          ) : null}
        </aside>
      </div>

      {/* Shared Component Exposure Matrix */}
      <section className="overflow-hidden rounded-xl border border-[#25364a] bg-[#101925]">
        <div className="border-b border-[#213245] px-5 py-3.5">
          <h2 className="text-sm font-semibold text-[#f1f5f9]">Shared Component Exposure Matrix</h2>
          <p className="text-xs text-[#a3b7cc]">
            Cross-reference of every software/firmware passport against the 3 participating suppliers.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[680px] text-left text-xs">
            <thead className="bg-[#0c141e] text-[11px] uppercase tracking-wider text-[#a3b7cc]">
              <tr>
                <th className="px-5 py-3 font-semibold">Component</th>
                <th className="px-4 py-3 font-semibold">Risk</th>
                {suppliers.map((s) => (
                  <th key={s.id} className="px-4 py-3 font-semibold">
                    {s.shortName} · {s.code}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1d2d40]">
              {componentMeta.map(({ cmp, risk, activeIncidents }) => (
                <tr key={cmp.id} className="hover:bg-[#142030]">
                  <td className="px-5 py-3">
                    <button
                      type="button"
                      onClick={() => openComponent(cmp.id)}
                      className="text-left hover:text-teal-200"
                    >
                      <div className="font-semibold text-[#f1f5f9]">{cmp.name}</div>
                      <div className="font-mono text-[11px] text-[#a3b7cc]">
                        {cmp.version} · {cmp.kind}
                      </div>
                    </button>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold text-[#f1f5f9]">{risk.score}</span>
                      <SeverityBadge severity={risk.tier} />
                    </div>
                  </td>
                  {suppliers.map((s) => {
                    const dep = cmp.deployments.find((d) => d.supplierId === s.id);
                    const hasWarn = activeIncidents.some((inc) =>
                      inc.partnerWarnings.some((w) => w.supplierId === s.id && w.status === 'pending'),
                    );
                    if (!dep) {
                      return (
                        <td key={s.id} className="px-4 py-3 text-[#8fa3b8]">
                          — Not deployed
                        </td>
                      );
                    }
                    return (
                      <td key={s.id} className="px-4 py-3">
                        <div className="flex flex-col gap-0.5">
                          <span className="font-mono text-[#f1f5f9]">
                            {dep.versionDeployed} · {dep.unitCount} units
                          </span>
                          {hasWarn ? (
                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-orange-300">
                              <AlertTriangle className="h-3 w-3" /> Alert pending
                            </span>
                          ) : activeIncidents.length > 0 ? (
                            <span className="text-[11px] text-amber-200">Under verification</span>
                          ) : (
                            <span className="text-[11px] text-emerald-300">Verified</span>
                          )}
                        </div>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
