import React from 'react';
import type { IncidentStatus, RiskTier, Severity, SyncState } from '../types/domain';

const SEVERITY_STYLES: Record<Severity, string> = {
  critical: 'bg-red-500/18 text-red-200 border-red-400/50',
  high: 'bg-orange-500/18 text-orange-200 border-orange-400/50',
  moderate: 'bg-amber-500/18 text-amber-100 border-amber-400/45',
  low: 'bg-emerald-500/18 text-emerald-200 border-emerald-400/45',
};

const STATUS_STYLES: Record<IncidentStatus, string> = {
  triage: 'bg-rose-500/18 text-rose-100 border-rose-400/45',
  investigating: 'bg-sky-500/18 text-sky-100 border-sky-400/45',
  contained: 'bg-amber-500/18 text-amber-100 border-amber-400/45',
  resolved: 'bg-emerald-500/18 text-emerald-100 border-emerald-400/45',
};

const SYNC_STYLES: Record<SyncState, string> = {
  synced: 'bg-teal-500/15 text-teal-100 border-teal-400/40',
  pending: 'bg-amber-500/18 text-amber-100 border-amber-400/50',
  syncing: 'bg-sky-500/18 text-sky-100 border-sky-400/50',
  failed: 'bg-red-500/20 text-red-100 border-red-400/55',
};

export const SeverityBadge: React.FC<{ severity: Severity | RiskTier; label?: string }> = ({
  severity,
  label,
}) => (
  <span
    className={`inline-flex items-center gap-1.5 rounded border px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wider ${SEVERITY_STYLES[severity]}`}
  >
    <span
      className={`h-1.5 w-1.5 rounded-full ${
        severity === 'critical'
          ? 'bg-red-400'
          : severity === 'high'
            ? 'bg-orange-400'
            : severity === 'moderate'
              ? 'bg-amber-300'
              : 'bg-emerald-400'
      }`}
    />
    {label ?? severity}
  </span>
);

export const StatusBadge: React.FC<{ status: IncidentStatus }> = ({ status }) => (
  <span
    className={`inline-flex items-center rounded border px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wider ${STATUS_STYLES[status]}`}
  >
    {status}
  </span>
);

export const SyncBadge: React.FC<{ syncState: SyncState }> = ({ syncState }) => (
  <span
    className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide ${SYNC_STYLES[syncState]}`}
  >
    <span
      className={`h-1.5 w-1.5 rounded-full ${
        syncState === 'synced'
          ? 'bg-teal-300'
          : syncState === 'pending'
            ? 'bg-amber-300'
            : syncState === 'failed'
              ? 'bg-red-400'
              : 'bg-sky-300'
      }`}
    />
    {syncState === 'pending'
      ? 'Pending Sync'
      : syncState === 'failed'
        ? 'Sync Failed'
        : syncState === 'syncing'
          ? 'Syncing…'
          : 'Synchronised'}
  </span>
);

/**
 * Pure SVG gauge with zero inline CSS `style` attributes so strict
 * `Content-Security-Policy: style-src 'self'` passes with no unsafe-inline.
 */
export const RiskScoreGauge: React.FC<{ score: number; tier: RiskTier; size?: number }> = ({
  score,
  tier,
  size = 92,
}) => {
  const stroke = 8;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const bounded = Math.max(0, Math.min(100, score));
  const offset = c - (bounded / 100) * c;

  const color =
    tier === 'critical'
      ? '#f87171'
      : tier === 'high'
        ? '#fb923c'
        : tier === 'moderate'
          ? '#fbbf24'
          : '#34d399';

  const sizeClass = size >= 92 ? 'h-24 w-24' : 'h-[82px] w-[82px]';

  return (
    <div
      className={`relative inline-flex shrink-0 items-center justify-center ${sizeClass}`}
      role="img"
      aria-label={`Risk score ${bounded} out of 100 (${tier})`}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90" aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#223244" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={offset}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center leading-none">
        <span className="font-mono text-2xl font-bold text-[#f1f5f9]">{bounded}</span>
        <span className="mt-1 text-[9px] font-semibold uppercase tracking-widest text-[#a3b7cc]">
          / 100
        </span>
      </div>
    </div>
  );
};

/**
 * Pure SVG horizontal progress meter — zero inline `style` attributes for strict CSP.
 */
export const MeterBar: React.FC<{
  value: number;
  fillHex: string;
  heightClass?: string;
  label: string;
}> = ({ value, fillHex, heightClass = 'h-2', label }) => {
  const pct = Math.max(0, Math.min(100, value));
  return (
    <div
      className={`w-full overflow-hidden rounded-full bg-[#1a293a] ${heightClass}`}
      role="progressbar"
      aria-valuenow={pct}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-label={label}
    >
      <svg viewBox="0 0 100 8" preserveAspectRatio="none" className="block h-full w-full" aria-hidden="true">
        <rect x="0" y="0" width={pct} height="8" rx="4" ry="4" fill={fillHex} />
      </svg>
    </div>
  );
};

export const LogoMark: React.FC<{ className?: string }> = ({ className = 'h-7 w-7' }) => (
  <svg viewBox="0 0 36 36" fill="none" className={className} aria-hidden="true">
    <path
      d="M18 3L5 8.5v9.8c0 7.6 5.5 13.7 13 15.7 7.5-2 13-8.1 13-15.7V8.5L18 3z"
      fill="#0d222b"
      stroke="#2dd4bf"
      strokeWidth="2"
    />
    <path
      d="M18 10L11 16.5L18 24L25 16.5L18 10Z"
      stroke="#38bdf8"
      strokeWidth="1.6"
      fill="#0b303f"
    />
    <circle cx="18" cy="10" r="2" fill="#2dd4bf" />
    <circle cx="11" cy="16.5" r="2" fill="#38bdf8" />
    <circle cx="25" cy="16.5" r="2" fill="#38bdf8" />
    <circle cx="18" cy="24" r="2" fill="#2dd4bf" />
  </svg>
);
