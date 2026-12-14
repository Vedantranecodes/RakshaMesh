import React, { useState } from 'react';
import {
  ClipboardCheck,
  CloudOff,
  Cpu,
  LayoutDashboard,
  Menu,
  Network,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Wifi,
  X,
} from 'lucide-react';
import { LogoMark } from './components/Badges';
import { SubmitEventModal } from './components/SubmitEventModal';
import { SyncQueueDrawer } from './components/SyncQueueDrawer';
import { ComponentPassportsScreen } from './screens/ComponentPassportsScreen';
import { IncidentCapsulesScreen } from './screens/IncidentCapsulesScreen';
import { OverviewDashboard } from './screens/OverviewDashboard';
import { ResponsePlaybookScreen } from './screens/ResponsePlaybookScreen';
import { SupplierNetworkScreen } from './screens/SupplierNetworkScreen';
import { RakshaMeshProvider, useRakshaMesh } from './state/store';
import type { OrgId, ScreenId } from './types/domain';
import { formatRelativeTime } from './utils/risk';

const NAV_ITEMS: Array<{
  id: ScreenId;
  label: string;
  sublabel: string;
  icon: React.FC<{ className?: string }>;
}> = [
  { id: 'overview', label: 'Overview', sublabel: 'Risk & posture', icon: LayoutDashboard },
  { id: 'network', label: 'Supplier Network', sublabel: 'Component-risk graph', icon: Network },
  { id: 'incidents', label: 'Incident Capsules', sublabel: 'Redacted & signed', icon: ShieldAlert },
  { id: 'passports', label: 'Component Passports', sublabel: 'SBOM & SHA-256', icon: Cpu },
  { id: 'playbook', label: 'Response Playbook', sublabel: '4-stage workflow', icon: ClipboardCheck },
];

const Shell: React.FC = () => {
  const { state, orgs, setActiveActor, setActiveScreen, toggleOffline, syncNow, resetDemo } =
    useRakshaMesh();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [syncOpen, setSyncOpen] = useState(false);
  const [submitOpen, setSubmitOpen] = useState(false);
  const [submitComponentId, setSubmitComponentId] = useState<string | undefined>(undefined);

  const openSubmit = (componentId?: string) => {
    setSubmitComponentId(componentId);
    setSubmitOpen(true);
  };

  const activeIncidentCount = state.incidents.filter((i) => i.status !== 'resolved').length;
  const pendingQueueCount = state.syncQueue.length;

  return (
    <div className="min-h-screen bg-[#090f15] text-[#e6edf3]">
      {/* Classification / Demo Notice Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-500/30 bg-[#1a180d] px-4 py-1 text-[11px] font-medium tracking-wider text-amber-200 no-print">
        <span className="uppercase">
          DEMO DATA // UNCLASSIFIED · SYNTHETIC DEFENCE SUPPLY-CHAIN SCENARIO
        </span>
        <span className="font-mono text-[10px] text-amber-200/80">
          Defensive use only · Offline-first local store
        </span>
      </div>

      {/* Top Command Header */}
      <header className="sticky top-0 z-30 flex flex-wrap items-center justify-between gap-3 border-b border-[#223447] bg-[#0c141d]/95 px-4 py-3 backdrop-blur no-print">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setSidebarOpen((v) => !v)}
            className="rounded-md border border-[#2a3f57] p-1.5 text-[#cbd5e1] lg:hidden"
            aria-label="Toggle navigation menu"
          >
            {sidebarOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>

          <button
            type="button"
            onClick={() => setActiveScreen('overview')}
            className="flex items-center gap-2.5 text-left"
          >
            <LogoMark className="h-8 w-8 shrink-0" />
            <div className="leading-tight">
              <div className="text-sm font-bold tracking-wide text-[#f1f5f9]">
                Raksha<span className="text-teal-400">Mesh</span>
              </div>
              <div className="hidden text-[10px] font-medium uppercase tracking-widest text-[#8ca2b8] sm:block">
                Cyber Resilience Hub
              </div>
            </div>
          </button>
        </div>

        {/* Right Command Controls */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Perspective Switcher */}
          <label className="flex items-center gap-2 rounded-md border border-[#2a3f57] bg-[#101925] px-2.5 py-1.5">
            <span className="hidden text-[10px] font-semibold uppercase tracking-wider text-[#8ca2b8] md:inline">
              View as
            </span>
            <select
              value={state.activeActor}
              onChange={(e) => setActiveActor(e.target.value as OrgId)}
              aria-label="Switch organisation perspective"
              className="bg-transparent text-xs font-semibold text-[#f1f5f9] focus:outline-none"
            >
              {orgs.map((o) => (
                <option key={o.id} value={o.id} className="bg-[#0f1722] text-[#f1f5f9]">
                  {o.shortName} — {o.code}
                </option>
              ))}
            </select>
          </label>

          {/* Offline Toggle + Sync Queue Pill */}
          <div className="flex items-center overflow-hidden rounded-md border border-[#2a3f57] bg-[#101925]">
            <button
              type="button"
              onClick={toggleOffline}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold transition ${
                state.isOffline
                  ? 'bg-amber-500/20 text-amber-200 hover:bg-amber-500/30'
                  : 'text-teal-200 hover:bg-[#172536]'
              }`}
              title="Toggle simulated offline / air-gapped mode"
            >
              {state.isOffline ? (
                <>
                  <CloudOff className="h-3.5 w-3.5 text-amber-300" />
                  <span>Offline</span>
                </>
              ) : (
                <>
                  <Wifi className="h-3.5 w-3.5 text-teal-400" />
                  <span>Online</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => setSyncOpen(true)}
              className="inline-flex items-center gap-1.5 border-l border-[#2a3f57] px-2.5 py-1.5 text-[11px] text-[#cbd5e1] hover:bg-[#172536]"
              title="Open offline sync queue"
            >
              {pendingQueueCount > 0 ? (
                <span className="rounded bg-amber-500/25 px-1.5 py-0.5 font-mono text-[10px] font-bold text-amber-200">
                  {pendingQueueCount} queued
                </span>
              ) : (
                <span className="hidden font-mono text-[10px] text-[#9fb0c3] sm:inline">
                  Synced {formatRelativeTime(state.lastSyncedAt)}
                </span>
              )}
            </button>

            {!state.isOffline && pendingQueueCount > 0 && (
              <button
                type="button"
                onClick={() => void syncNow()}
                disabled={state.isSyncing}
                className="inline-flex items-center gap-1 border-l border-[#2a3f57] bg-sky-500/20 px-2.5 py-1.5 text-[11px] font-semibold text-sky-100 hover:bg-sky-500/30"
              >
                <RefreshCw className={`h-3 w-3 ${state.isSyncing ? 'animate-spin' : ''}`} />
                Sync
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => openSubmit('cmp-rtos')}
            className="hidden items-center gap-1.5 rounded-md bg-teal-500 px-3 py-1.5 text-xs font-bold text-[#041418] hover:bg-teal-400 sm:inline-flex"
          >
            <ShieldAlert className="h-3.5 w-3.5" />
            Submit Event
          </button>
        </div>
      </header>

      <div className="mx-auto flex w-full max-w-[1600px]">
        {/* Persistent Sidebar Navigation */}
        <aside
          className={`${
            sidebarOpen ? 'fixed inset-y-0 left-0 z-40 flex' : 'hidden'
          } w-64 shrink-0 flex-col justify-between border-r border-[#213245] bg-[#0c141d] pt-4 lg:sticky lg:top-[57px] lg:flex lg:h-[calc(100vh-81px)] no-print`}
        >
          <nav className="space-y-1 px-3" aria-label="Main navigation">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = state.activeScreen === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActiveScreen(item.id);
                    setSidebarOpen(false);
                  }}
                  className={`flex w-full items-center gap-3 rounded-lg border px-3 py-2.5 text-left transition ${
                    isActive
                      ? 'border-teal-500/45 bg-teal-500/12 text-[#f1f5f9]'
                      : 'border-transparent text-[#9fb0c3] hover:bg-[#142030] hover:text-[#e6edf3]'
                  }`}
                >
                  <Icon
                    className={`h-4.5 w-4.5 shrink-0 ${
                      isActive ? 'text-teal-300' : 'text-[#7f95ad]'
                    }`}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold">{item.label}</div>
                    <div className="text-[10px] text-[#7f95ad]">{item.sublabel}</div>
                  </div>
                  {item.id === 'incidents' && activeIncidentCount > 0 && (
                    <span className="rounded bg-orange-500/20 px-1.5 py-0.5 font-mono text-[10px] font-bold text-orange-200">
                      {activeIncidentCount}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* Sidebar Footer */}
          <div className="space-y-3 border-t border-[#1e2e40] p-4">
            <div className="rounded-lg border border-[#223447] bg-[#101925] p-3 text-[11px]">
              <div className="font-semibold text-[#e6edf3]">Mesh Integrity</div>
              <div className="mt-1 flex items-center justify-between text-[#9fb0c3]">
                <span>Sync Queue</span>
                <span className="font-mono text-teal-200">{pendingQueueCount} pending</span>
              </div>
              <div className="mt-0.5 flex items-center justify-between text-[#9fb0c3]">
                <span>Exports Logged</span>
                <span className="font-mono text-sky-200">{state.exportCount}</span>
              </div>
              <button
                type="button"
                onClick={() => setSyncOpen(true)}
                className="mt-2 w-full rounded border border-[#2d435c] bg-[#162333] py-1 text-[11px] font-semibold text-[#cbd5e1] hover:bg-[#1f3147]"
              >
                Manage Sync Queue
              </button>
            </div>

            <button
              type="button"
              onClick={() => void resetDemo()}
              className="flex w-full items-center justify-center gap-1.5 rounded-md border border-[#2a3f57] bg-[#0f1722] px-3 py-1.5 text-[11px] font-semibold text-[#9fb0c3] hover:bg-[#172536] hover:text-white"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset Seeded Demo Data
            </button>
          </div>
        </aside>

        {/* Mobile sidebar backdrop */}
        {sidebarOpen && (
          <div
            className="fixed inset-0 z-30 bg-black/60 lg:hidden no-print"
            onClick={() => setSidebarOpen(false)}
          />
        )}

        {/* Active Screen */}
        <main className="min-w-0 flex-1 p-4 sm:p-6">
          {state.activeScreen === 'overview' && (
            <OverviewDashboard
              onOpenSubmit={openSubmit}
              onOpenSyncQueue={() => setSyncOpen(true)}
            />
          )}
          {state.activeScreen === 'network' && (
            <SupplierNetworkScreen onOpenSubmit={openSubmit} />
          )}
          {state.activeScreen === 'incidents' && (
            <IncidentCapsulesScreen onOpenSubmit={openSubmit} />
          )}
          {state.activeScreen === 'passports' && (
            <ComponentPassportsScreen onOpenSubmit={openSubmit} />
          )}
          {state.activeScreen === 'playbook' && <ResponsePlaybookScreen />}
        </main>
      </div>

      <SyncQueueDrawer open={syncOpen} onClose={() => setSyncOpen(false)} />
      <SubmitEventModal
        open={submitOpen}
        onClose={() => setSubmitOpen(false)}
        defaultComponentId={submitComponentId}
      />
    </div>
  );
};

export function App() {
  return (
    <RakshaMeshProvider>
      <Shell />
    </RakshaMeshProvider>
  );
}

export default App;
