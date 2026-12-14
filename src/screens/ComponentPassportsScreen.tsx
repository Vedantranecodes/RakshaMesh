import React, { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Cpu,
  ExternalLink,
  FileUp,
  Hash,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { RiskScoreGauge, SeverityBadge, StatusBadge } from '../components/Badges';
import { SbomImportModal } from '../components/SbomImportModal';
import { useRakshaMesh } from '../state/store';
import { computeComponentRisk, formatUtcTime, getOrgById } from '../utils/risk';

interface ComponentPassportsScreenProps {
  onOpenSubmit: (componentId?: string) => void;
}

export const ComponentPassportsScreen: React.FC<ComponentPassportsScreenProps> = ({
  onOpenSubmit,
}) => {
  const { state, orgs, pushToast, openComponent, openIncident, setActiveScreen, importSbomDocument } = useRakshaMesh();
  const [query, setQuery] = useState('');
  const [kindFilter, setKindFilter] = useState<'all' | 'firmware' | 'software'>('all');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [sbomOpen, setSbomOpen] = useState(false);

  const enriched = useMemo(
    () =>
      state.components.map((cmp) => ({
        cmp,
        risk: computeComponentRisk(cmp, state.incidents),
        incidents: state.incidents.filter((i) => i.componentId === cmp.id),
      })),
    [state.components, state.incidents],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return enriched.filter(({ cmp }) => {
      if (kindFilter !== 'all' && cmp.kind !== kindFilter) return false;
      if (!q) return true;
      return (
        cmp.name.toLowerCase().includes(q) ||
        cmp.version.toLowerCase().includes(q) ||
        cmp.originSupplier.toLowerCase().includes(q) ||
        cmp.sha256.toLowerCase().includes(q)
      );
    });
  }, [enriched, query, kindFilter]);

  const hasFilters = query.trim().length > 0 || kindFilter !== 'all';
  const clearFilters = () => {
    setQuery('');
    setKindFilter('all');
  };

  const selected =
    filtered.find((e) => e.cmp.id === state.selectedComponentId) ?? filtered[0] ?? null;

  const handleCopyHash = async (id: string, name: string, hash: string) => {
    try {
      await navigator.clipboard.writeText(hash);
      setCopiedId(id);
      pushToast({
        kind: 'success',
        title: 'SHA-256 digest copied',
        description: `${name} golden hash copied to clipboard.`,
      });
      window.setTimeout(() => setCopiedId(null), 1600);
    } catch {
      pushToast({
        kind: 'warning',
        title: 'Clipboard unavailable',
        description: 'Select and copy the SHA-256 hash text manually.',
      });
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-widest text-sky-300">
            <Cpu className="h-4 w-4" />
            Digital SBOM Registry
          </div>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-[#f1f5f9]">
            Component Passports
          </h1>
          <p className="mt-1 text-sm text-[#a3b7cc]">
            Software and firmware records showing version, origin supplier, SHA-256 hash, dynamic risk factors, and affected organisations.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSbomOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-md border border-sky-400/45 bg-sky-500/18 px-3.5 py-2 text-xs font-semibold text-sky-100 hover:bg-sky-500/28"
          >
            <FileUp className="h-4 w-4" />
            Import SBOM JSON
          </button>
          <button
            type="button"
            onClick={() => onOpenSubmit(selected?.cmp.id)}
            className="inline-flex items-center gap-1.5 rounded-md bg-teal-500 px-3.5 py-2 text-xs font-bold text-[#041418] hover:bg-teal-400"
          >
            <ShieldAlert className="h-4 w-4" />
            Report Event for Selected
          </button>
        </div>
      </div>

      <div className="grid gap-5 xl:grid-cols-12">
        {/* Selector List */}
        <aside className="space-y-3 rounded-xl border border-[#25364a] bg-[#101925] p-4 xl:col-span-4">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[#94a8bd]" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search name, supplier, hash…"
              aria-label="Search component passports"
              className="w-full rounded-md border border-[#2a3f57] bg-[#0b131d] py-2 pl-9 pr-3 text-xs text-[#f1f5f9] placeholder-[#8fa3b8]"
            />
          </div>

          <div className="flex gap-1.5" role="group" aria-label="Filter by component type">
            {(['all', 'firmware', 'software'] as const).map((k) => (
              <button
                key={k}
                type="button"
                aria-pressed={kindFilter === k}
                onClick={() => setKindFilter(k)}
                className={`rounded border px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide ${
                  kindFilter === k
                    ? 'border-sky-400/60 bg-sky-500/20 text-sky-100'
                    : 'border-[#25364a] bg-[#0c141e] text-[#a3b7cc] hover:text-white'
                }`}
              >
                {k}
              </button>
            ))}
          </div>

          <div className="space-y-2">
            {filtered.map(({ cmp, risk }) => {
              const isSelected = selected?.cmp.id === cmp.id;
              return (
                <button
                  key={cmp.id}
                  type="button"
                  onClick={() => openComponent(cmp.id)}
                  className={`block w-full rounded-lg border p-3 text-left transition ${
                    isSelected
                      ? 'border-sky-400/70 bg-sky-500/12'
                      : 'border-[#213245] bg-[#0b131d] hover:border-[#35506e]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-[#f1f5f9]">{cmp.name}</div>
                      <div className="mt-0.5 font-mono text-[11px] text-[#a3b7cc]">
                        {cmp.version} · {cmp.kind}
                      </div>
                    </div>
                    <SeverityBadge severity={risk.tier} label={`${risk.score}`} />
                  </div>
                  <div className="mt-2 flex items-center justify-between text-[11px] text-[#a3b7cc]">
                    <span>{cmp.originSupplier}</span>
                    <span>
                      {cmp.deployments.length} org{cmp.deployments.length === 1 ? '' : 's'}
                    </span>
                  </div>
                </button>
              );
            })}

            {filtered.length === 0 && (
              <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-[#2f455e] bg-[#0b131d] px-4 py-8 text-center">
                <Cpu className="h-6 w-6 text-[#94a8bd]" />
                <p className="mt-2 text-xs font-semibold text-[#f1f5f9]">
                  No components match your filter
                </p>
                {hasFilters && (
                  <button
                    type="button"
                    onClick={clearFilters}
                    className="mt-3 inline-flex items-center gap-1 rounded border border-sky-400/45 bg-sky-500/15 px-3 py-1.5 text-[11px] font-semibold text-sky-100 hover:bg-sky-500/25"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Clear filters
                  </button>
                )}
              </div>
            )}
          </div>
        </aside>

        {/* Passport Detail */}
        {selected ? (
          <div className="space-y-5 xl:col-span-8">
            <section className="rounded-xl border border-[#25364a] bg-[#101925] p-5">
              <div className="flex flex-wrap items-start justify-between gap-5">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded border border-[#2d435c] bg-[#162333] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-sky-200">
                      {selected.cmp.kind}
                    </span>
                    <span className="font-mono text-xs text-[#a3b7cc]">{selected.cmp.sbomId}</span>
                    <span
                      className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-semibold uppercase ${
                        selected.cmp.buildSignatureStatus === 'verified'
                          ? 'border-emerald-400/40 bg-emerald-500/14 text-emerald-100'
                          : selected.cmp.buildSignatureStatus === 'mismatch'
                            ? 'border-red-400/50 bg-red-500/18 text-red-100'
                            : 'border-amber-400/45 bg-amber-500/14 text-amber-100'
                      }`}
                    >
                      <ShieldCheck className="h-3 w-3" />
                      Build: {selected.cmp.buildSignatureStatus}
                    </span>
                  </div>

                  <h2 className="mt-2 text-xl font-bold text-[#f1f5f9]">
                    {selected.cmp.name}{' '}
                    <span className="font-mono text-base font-medium text-teal-200">
                      {selected.cmp.version}
                    </span>
                  </h2>
                  <p className="mt-1.5 text-sm leading-relaxed text-[#cbd5e1]">
                    {selected.cmp.description}
                  </p>

                  <dl className="mt-4 grid gap-3 sm:grid-cols-3">
                    <div>
                      <dt className="text-[10px] font-semibold uppercase tracking-wider text-[#a3b7cc]">
                        Origin Supplier
                      </dt>
                      <dd className="mt-0.5 text-xs font-semibold text-[#f1f5f9]">
                        {selected.cmp.originSupplier}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[10px] font-semibold uppercase tracking-wider text-[#a3b7cc]">
                        Category
                      </dt>
                      <dd className="mt-0.5 text-xs text-[#f1f5f9]">{selected.cmp.category}</dd>
                    </div>
                    <div>
                      <dt className="text-[10px] font-semibold uppercase tracking-wider text-[#a3b7cc]">
                        SBOM Standard
                      </dt>
                      <dd className="mt-0.5 font-mono text-xs text-[#f1f5f9]">
                        {selected.cmp.sbomFormat}
                      </dd>
                    </div>
                  </dl>
                </div>

                <div className="flex flex-col items-center rounded-xl border border-[#223447] bg-[#0b131d] px-5 py-4">
                  <RiskScoreGauge score={selected.risk.score} tier={selected.risk.tier} size={96} />
                  <div className="mt-2">
                    <SeverityBadge severity={selected.risk.tier} label={`${selected.risk.tier} risk`} />
                  </div>
                </div>
              </div>

              {/* SHA-256 Hash Block */}
              <div className="mt-5 rounded-lg border border-[#213245] bg-[#0b131d] p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#a3b7cc]">
                    <Hash className="h-3.5 w-3.5 text-teal-300" />
                    SHA-256 Golden Component Digest
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      void handleCopyHash(selected.cmp.id, selected.cmp.name, selected.cmp.sha256)
                    }
                    className="inline-flex items-center gap-1 rounded border border-[#2d435c] bg-[#142030] px-2 py-1 text-[11px] font-semibold text-[#f1f5f9] hover:bg-[#1c2d42]"
                  >
                    {copiedId === selected.cmp.id ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-300" /> Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" /> Copy Hash
                      </>
                    )}
                  </button>
                </div>
                <div className="mt-2 break-all font-mono text-xs text-teal-200">
                  {selected.cmp.sha256}
                </div>
              </div>

              {selected.cmp.patchAvailable && (
                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-teal-400/40 bg-teal-500/12 px-3.5 py-2.5 text-xs">
                  <span className="text-teal-100">
                    Verified mitigation build available:{' '}
                    <strong className="font-mono">{selected.cmp.recommendedVersion}</strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => setActiveScreen('network')}
                    className="inline-flex items-center gap-1 font-semibold text-teal-100 hover:text-white"
                  >
                    View blast radius <ExternalLink className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </section>

            {/* Risk Factor Breakdown & Affected Orgs */}
            <div className="grid gap-5 lg:grid-cols-2">
              <section className="rounded-xl border border-[#25364a] bg-[#101925] p-5">
                <h3 className="text-sm font-semibold text-[#f1f5f9]">Risk Score Factors</h3>
                <p className="mt-0.5 text-xs text-[#a3b7cc]">
                  Transparent scoring contributors driving this passport&apos;s rating.
                </p>
                <ul className="mt-3 space-y-2">
                  {selected.risk.factors.map((f) => (
                    <li
                      key={`${f.label}-${f.note}`}
                      className="flex items-start justify-between gap-3 rounded-lg border border-[#1f2f42] bg-[#0b131d] px-3 py-2.5 text-xs"
                    >
                      <div>
                        <div className="font-semibold text-[#f1f5f9]">{f.label}</div>
                        <div className="mt-0.5 text-[11px] text-[#a3b7cc]">{f.note}</div>
                      </div>
                      <span
                        className={`shrink-0 rounded px-2 py-0.5 font-mono text-xs font-bold ${
                          f.delta < 0
                            ? 'bg-emerald-500/18 text-emerald-200'
                            : f.delta >= 20
                              ? 'bg-red-500/18 text-red-200'
                              : 'bg-amber-500/18 text-amber-100'
                        }`}
                      >
                        {f.delta > 0 ? `+${f.delta}` : f.delta}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>

              <section className="rounded-xl border border-[#25364a] bg-[#101925] p-5">
                <h3 className="text-sm font-semibold text-[#f1f5f9]">
                  Affected Organisations ({selected.cmp.deployments.length})
                </h3>
                <p className="mt-0.5 text-xs text-[#a3b7cc]">
                  Suppliers deploying this component version across tracked facilities.
                </p>
                <ul className="mt-3 space-y-2.5">
                  {selected.cmp.deployments.map((dep) => {
                    const org = getOrgById(orgs, dep.supplierId);
                    const pendingWarn = selected.incidents.some(
                      (i) =>
                        i.status !== 'resolved' &&
                        i.partnerWarnings.some(
                          (w) => w.supplierId === dep.supplierId && w.status === 'pending',
                        ),
                    );
                    return (
                      <li
                        key={dep.supplierId}
                        className="rounded-lg border border-[#1f2f42] bg-[#0b131d] p-3 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-[#f1f5f9]">
                            {org.shortName} · {org.name}
                          </span>
                          <span className="font-mono text-teal-200">{dep.unitCount} units</span>
                        </div>
                        <div className="mt-1 text-[11px] text-[#a3b7cc]">
                          {dep.environment} · Deployed {dep.versionDeployed}
                        </div>
                        <div className="mt-1.5 flex items-center justify-between text-[11px]">
                          <span className="text-[#94a8bd]">
                            Checked {formatUtcTime(dep.lastVerifiedAt)}
                          </span>
                          {pendingWarn ? (
                            <span className="font-semibold text-orange-300">Alert Pending</span>
                          ) : (
                            <span className="font-semibold text-emerald-300">Monitoring</span>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </section>
            </div>

            {/* Linked Capsules */}
            <section className="rounded-xl border border-[#25364a] bg-[#101925] p-5">
              <h3 className="text-sm font-semibold text-[#f1f5f9]">
                Linked Incident Capsules ({selected.incidents.length})
              </h3>
              {selected.incidents.length === 0 ? (
                <div className="mt-3 flex items-center gap-2 rounded-lg border border-dashed border-[#2f455e] bg-[#0b131d] px-4 py-4 text-xs text-[#a3b7cc]">
                  <ShieldCheck className="h-4 w-4 text-emerald-300" />
                  No incident capsules reference this component yet. Use &ldquo;Report Event for Selected&rdquo; to simulate one.
                </div>
              ) : (
                <div className="mt-3 space-y-2">
                  {selected.incidents.map((inc) => (
                    <button
                      key={inc.id}
                      type="button"
                      onClick={() => openIncident(inc.id)}
                      className="flex w-full flex-wrap items-center justify-between gap-2 rounded-lg border border-[#1f2f42] bg-[#0b131d] px-3.5 py-2.5 text-left hover:border-teal-400/50"
                    >
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs font-bold text-teal-200">{inc.id}</span>
                          <SeverityBadge severity={inc.severity} />
                          <StatusBadge status={inc.status} />
                        </div>
                        <div className="mt-1 text-xs font-medium text-[#f1f5f9]">{inc.title}</div>
                      </div>
                      <span className="text-xs font-semibold text-teal-200">Open capsule →</span>
                    </button>
                  ))}
                </div>
              )}
            </section>
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[#2f455e] bg-[#101925] p-12 text-center xl:col-span-8">
            <Cpu className="h-9 w-9 text-[#94a8bd]" />
            <h2 className="mt-3 text-base font-bold text-[#f1f5f9]">No component selected</h2>
            <p className="mt-1 max-w-sm text-xs text-[#a3b7cc]">
              Clear your search query or type filter to inspect all {state.components.length} component passports.
            </p>
            {hasFilters && (
              <button
                type="button"
                onClick={clearFilters}
                className="mt-4 rounded-md border border-sky-400/45 bg-sky-500/15 px-3.5 py-2 text-xs font-semibold text-sky-100 hover:bg-sky-500/25"
              >
                Clear Filters
              </button>
            )}
          </div>
        )}
      </div>

      <SbomImportModal
        open={sbomOpen}
        onClose={() => setSbomOpen(false)}
        onImport={importSbomDocument}
      />
    </div>
  );
};
