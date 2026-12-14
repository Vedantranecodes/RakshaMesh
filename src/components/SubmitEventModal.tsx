import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  EyeOff,
  KeyRound,
  Lock,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { DEMO_SUPPLIER_A_PRESET } from '../data/seed';
import { useRakshaMesh } from '../state/store';
import type { Indicator, NewEventDraft, Severity, SupplierId } from '../types/domain';
import { ApiError } from '../utils/api';
import { redactFreeText } from '../utils/crypto';
import { parseBlocklist, scanProseSensitivity } from '../utils/privacy';
import { getOrgById } from '../utils/risk';

interface SubmitEventModalProps {
  open: boolean;
  onClose: () => void;
  defaultComponentId?: string;
}

const EVENT_TYPES = [
  'Integrity Mismatch',
  'Telemetry Anomaly',
  'Certificate / Verification Drift',
  'Config Deviation',
  'Policy / Schema Check',
  'Supply-Chain Advisory',
];

export const SubmitEventModal: React.FC<SubmitEventModalProps> = ({
  open,
  onClose,
  defaultComponentId,
}) => {
  const { state, orgs, submitSuspiciousEvent } = useRakshaMesh();
  const [draft, setDraft] = useState<NewEventDraft>({ ...DEMO_SUPPLIER_A_PRESET });
  const [submitting, setSubmitting] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!open) return;
    setErrors({});
    setDraft({
      ...DEMO_SUPPLIER_A_PRESET,
      originOrgId:
        state.activeActor === 'sup-a' || state.activeActor === 'sup-b' || state.activeActor === 'sup-c'
          ? state.activeActor
          : 'sup-a',
      componentId: defaultComponentId ?? DEMO_SUPPLIER_A_PRESET.componentId,
      privacyReviewConfirmed: false,
    });
  }, [open, defaultComponentId, state.activeActor]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, submitting, onClose]);

  const selectedComponent = useMemo(
    () => state.components.find((c) => c.id === draft.componentId) ?? state.components[0],
    [state.components, draft.componentId],
  );

  const partnersToWarn = useMemo(
    () =>
      selectedComponent
        ? selectedComponent.deployments
            .map((d) => d.supplierId)
            .filter((sid): sid is SupplierId => sid !== state.activeActor)
        : [],
    [selectedComponent, state.activeActor],
  );

  const extraSecrets = useMemo(
    () => [
      { value: draft.affectedAssetInternal, token: '[REDACTED-ASSET]' },
      { value: draft.internalHostIp, token: '[REDACTED-IP]' },
      { value: draft.operatorBadge, token: '[REDACTED-OPERATOR]' },
      { value: draft.facilityBay, token: '[REDACTED-FACILITY]' },
    ],
    [draft.affectedAssetInternal, draft.internalHostIp, draft.operatorBadge, draft.facilityBay],
  );

  const blocklist = useMemo(() => parseBlocklist(draft.customBlocklistText), [draft.customBlocklistText]);

  const titlePreview = useMemo(
    () => redactFreeText(draft.title, extraSecrets, blocklist),
    [draft.title, extraSecrets, blocklist],
  );
  const redactionPreview = useMemo(
    () => redactFreeText(draft.summary, extraSecrets, blocklist),
    [draft.summary, extraSecrets, blocklist],
  );
  const heuristicFindings = useMemo(
    () => [
      ...scanProseSensitivity(titlePreview.sanitized),
      ...scanProseSensitivity(redactionPreview.sanitized),
    ],
    [titlePreview.sanitized, redactionPreview.sanitized],
  );

  if (!open || !selectedComponent) return null;

  const isCoordinator = state.activeActor === 'cc-01';

  const validate = (): boolean => {
    const next: Record<string, string> = {};
    if (isCoordinator) {
      next.form = 'Only authenticated Supplier sessions (A, B, or C) can submit incident capsules (RBAC). Switch session first.';
    }
    if (draft.title.trim().length < 6) {
      next.title = 'Enter a descriptive event title (at least 6 characters).';
    }
    if (draft.summary.trim().length < 20) {
      next.summary = 'Provide at least 20 characters describing the defensive observation.';
    }
    if (draft.indicatorValue.trim().length < 4) {
      next.indicatorValue = 'Provide a checksum, config drift, or telemetry indicator value.';
    }
    if (heuristicFindings.length > 0 && !draft.privacyReviewConfirmed) {
      next.review = 'Confirm human privacy review of the flagged prose terms below before sharing.';
    }
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validate()) return;
    setSubmitting(true);
    try {
      await submitSuspiciousEvent(draft);
      onClose();
    } catch (err) {
      if (err instanceof ApiError) {
        setErrors({ form: err.message });
      } else {
        setErrors({ form: 'Unable to reach backend API to vault and sign capsule.' });
      }
    } finally {
      setSubmitting(false);
    }
  };

  const activeOrg = getOrgById(orgs, state.activeActor);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-[2px] no-print"
      role="dialog"
      aria-modal="true"
      aria-label="Submit Suspicious Event"
      onClick={() => {
        if (!submitting) onClose();
      }}
    >
      <div
        className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-[#2f4763] bg-[#0f1722] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#24364a] bg-[#111c29] px-5 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-amber-400/45 bg-amber-500/15">
              <ShieldAlert className="h-5 w-5 text-amber-300" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-[#f1f5f9]">
                Submit Suspicious Event → Vaulted, Signed & ECDH-Sealed Capsule
              </h2>
              <p className="text-xs text-[#a3b7cc]">
                Authenticated as <strong className="text-teal-200">{activeOrg.shortName}</strong> · Server enforces allowlist redaction, heuristic prose gate, anomaly scoring & RBAC.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="rounded-md p-1.5 text-[#a3b7cc] hover:bg-[#1e2f44] hover:text-white disabled:opacity-40"
            aria-label="Close modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form noValidate onSubmit={(e) => void handleSubmit(e)} className="grid flex-1 overflow-y-auto lg:grid-cols-12">
          {/* Left Form */}
          <div className="space-y-4 p-5 lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-teal-400/35 bg-teal-500/10 px-3 py-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-teal-100">
                <Sparkles className="h-3.5 w-3.5 text-teal-300" />
                Pre-loaded AstraRTOS v4.2.1 defensive demo scenario
              </span>
              <button
                type="button"
                onClick={() => {
                  setDraft({ ...DEMO_SUPPLIER_A_PRESET, originOrgId: state.activeActor === 'cc-01' ? 'sup-a' : state.activeActor });
                  setErrors({});
                }}
                className="text-[11px] font-semibold text-teal-200 underline hover:text-white"
              >
                Restore preset
              </button>
            </div>

            {errors.form && (
              <div role="alert" className="rounded-md border border-red-400/50 bg-red-500/15 px-3 py-2 text-xs text-red-100">
                {errors.form}
              </div>
            )}

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-md border border-[#2c4057] bg-[#0b121b] px-3 py-2">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-[#a3b7cc]">
                  Authenticated Originator (RBAC)
                </div>
                <div className="mt-0.5 text-xs font-semibold text-[#f1f5f9]">
                  {activeOrg.shortName} — {activeOrg.name}
                </div>
              </div>

              <label className="block">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-[#a3b7cc]">
                  Affected Component
                </span>
                <select
                  value={draft.componentId}
                  onChange={(e) => setDraft({ ...draft, componentId: e.target.value })}
                  className="mt-1 w-full rounded-md border border-[#2c4057] bg-[#0b121b] px-3 py-2 text-sm text-[#f1f5f9] focus:border-teal-400"
                >
                  {state.components.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} {c.version} ({c.deployments.length} org{c.deployments.length === 1 ? '' : 's'})
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <label className="block sm:col-span-2">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-[#a3b7cc]">
                  Event Title *
                </span>
                <input
                  type="text"
                  value={draft.title}
                  onChange={(e) => {
                    setDraft({ ...draft, title: e.target.value });
                    if (errors.title) setErrors({ ...errors, title: '' });
                  }}
                  aria-invalid={Boolean(errors.title)}
                  className={`mt-1 w-full rounded-md border bg-[#0b121b] px-3 py-2 text-sm text-[#f1f5f9] focus:border-teal-400 ${
                    errors.title ? 'border-red-400' : 'border-[#2c4057]'
                  }`}
                />
                {errors.title && (
                  <span role="alert" className="mt-1 block text-[11px] text-red-300">
                    {errors.title}
                  </span>
                )}
              </label>

              <label className="block">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-[#a3b7cc]">
                  Severity
                </span>
                <select
                  value={draft.severity}
                  onChange={(e) => setDraft({ ...draft, severity: e.target.value as Severity })}
                  className="mt-1 w-full rounded-md border border-[#2c4057] bg-[#0b121b] px-3 py-2 text-sm text-[#f1f5f9] focus:border-teal-400"
                >
                  <option value="low">Low</option>
                  <option value="moderate">Moderate</option>
                  <option value="high">High</option>
                  <option value="critical">Critical</option>
                </select>
              </label>
            </div>

            <label className="block">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#a3b7cc]">
                Summary * (Auto-redacts IPs, hosts, emails, tokens, badges & facility tags)
              </span>
              <textarea
                rows={3}
                value={draft.summary}
                onChange={(e) => {
                  setDraft({ ...draft, summary: e.target.value, privacyReviewConfirmed: false });
                  if (errors.summary) setErrors({ ...errors, summary: '' });
                }}
                aria-invalid={Boolean(errors.summary)}
                className={`mt-1 w-full rounded-md border bg-[#0b121b] px-3 py-2 text-xs leading-relaxed text-[#f1f5f9] focus:border-teal-400 ${
                  errors.summary ? 'border-red-400' : 'border-[#2c4057]'
                }`}
              />
              {errors.summary && (
                <span role="alert" className="mt-1 block text-[11px] text-red-300">
                  {errors.summary}
                </span>
              )}
            </label>

            <label className="block">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#a3b7cc]">
                Custom Blocklist Words (Optional · comma-separated codenames or vendor terms)
              </span>
              <input
                type="text"
                value={draft.customBlocklistText}
                onChange={(e) => setDraft({ ...draft, customBlocklistText: e.target.value })}
                placeholder="e.g. Project Falcon, Garuda, internal-codename"
                className="mt-1 w-full rounded-md border border-[#2c4057] bg-[#0b121b] px-3 py-1.5 text-xs text-[#f1f5f9] placeholder-[#8fa3b8]"
              />
            </label>

            <div className="rounded-lg border border-[#26384d] bg-[#121d2b] p-3">
              <div className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-amber-200">
                <Lock className="h-3.5 w-3.5" />
                Enclave-Only Local Fields (Stored Encrypted in Server AES-256-GCM Vault)
              </div>
              <div className="grid gap-2.5 sm:grid-cols-2">
                <label className="block">
                  <span className="text-[11px] text-[#a3b7cc]">Internal Asset Tag</span>
                  <input
                    type="text"
                    value={draft.affectedAssetInternal}
                    onChange={(e) => setDraft({ ...draft, affectedAssetInternal: e.target.value })}
                    className="mt-1 w-full rounded border border-[#2c4057] bg-[#0b121b] px-2.5 py-1.5 font-mono text-xs text-[#f1f5f9]"
                  />
                </label>
                <label className="block">
                  <span className="text-[11px] text-[#a3b7cc]">Shared Redacted Alias</span>
                  <input
                    type="text"
                    value={draft.affectedAssetAlias}
                    onChange={(e) => setDraft({ ...draft, affectedAssetAlias: e.target.value })}
                    className="mt-1 w-full rounded border border-[#2c4057] bg-[#0b121b] px-2.5 py-1.5 text-xs text-[#f1f5f9]"
                  />
                </label>
                <label className="block">
                  <span className="text-[11px] text-[#a3b7cc]">Internal Management IP</span>
                  <input
                    type="text"
                    value={draft.internalHostIp}
                    onChange={(e) => setDraft({ ...draft, internalHostIp: e.target.value })}
                    className="mt-1 w-full rounded border border-[#2c4057] bg-[#0b121b] px-2.5 py-1.5 font-mono text-xs text-[#f1f5f9]"
                  />
                </label>
                <label className="block">
                  <span className="text-[11px] text-[#a3b7cc]">Operator Badge ID</span>
                  <input
                    type="text"
                    value={draft.operatorBadge}
                    onChange={(e) => setDraft({ ...draft, operatorBadge: e.target.value })}
                    className="mt-1 w-full rounded border border-[#2c4057] bg-[#0b121b] px-2.5 py-1.5 font-mono text-xs text-[#f1f5f9]"
                  />
                </label>
                <label className="block">
                  <span className="text-[11px] text-[#a3b7cc]">Facility Location Tag</span>
                  <input
                    type="text"
                    value={draft.facilityBay}
                    onChange={(e) => setDraft({ ...draft, facilityBay: e.target.value })}
                    className="mt-1 w-full rounded border border-[#2c4057] bg-[#0b121b] px-2.5 py-1.5 font-mono text-xs text-[#f1f5f9]"
                  />
                </label>
                <label className="block">
                  <span className="text-[11px] text-[#a3b7cc]">Event Classification</span>
                  <select
                    value={draft.eventType}
                    onChange={(e) => setDraft({ ...draft, eventType: e.target.value })}
                    className="mt-1 w-full rounded border border-[#2c4057] bg-[#0b121b] px-2.5 py-1.5 text-xs text-[#f1f5f9]"
                  >
                    {EVENT_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <label className="block">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-[#a3b7cc]">
                  Indicator Type
                </span>
                <select
                  value={draft.indicatorType}
                  onChange={(e) =>
                    setDraft({ ...draft, indicatorType: e.target.value as Indicator['type'] })
                  }
                  className="mt-1 w-full rounded-md border border-[#2c4057] bg-[#0b121b] px-2.5 py-2 text-xs text-[#f1f5f9]"
                >
                  <option value="checksum_drift">Checksum Drift</option>
                  <option value="signature_mismatch">Signature Mismatch</option>
                  <option value="telemetry_anomaly">Telemetry Anomaly</option>
                  <option value="config_deviation">Config Deviation</option>
                  <option value="policy_violation">Policy Violation</option>
                </select>
              </label>
              <label className="block sm:col-span-2">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-[#a3b7cc]">
                  Defensive Indicator Value *
                </span>
                <input
                  type="text"
                  value={draft.indicatorValue}
                  onChange={(e) => {
                    setDraft({ ...draft, indicatorValue: e.target.value });
                    if (errors.indicatorValue) setErrors({ ...errors, indicatorValue: '' });
                  }}
                  aria-invalid={Boolean(errors.indicatorValue)}
                  className={`mt-1 w-full rounded-md border bg-[#0b121b] px-3 py-2 font-mono text-xs text-[#f1f5f9] ${
                    errors.indicatorValue ? 'border-red-400' : 'border-[#2c4057]'
                  }`}
                />
                {errors.indicatorValue && (
                  <span role="alert" className="mt-1 block text-[11px] text-red-300">
                    {errors.indicatorValue}
                  </span>
                )}
              </label>
            </div>
          </div>

          {/* Right Live Preview & Heuristic Privacy Gate */}
          <div className="flex flex-col justify-between gap-4 border-t border-[#24364a] bg-[#0b121b] p-5 lg:col-span-5 lg:border-l lg:border-t-0">
            <div className="space-y-4">
              <div>
                <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-teal-300">
                  <EyeOff className="h-4 w-4" />
                  Hybrid Privacy Preview (RM-PRIV-STRICT v2.2)
                </div>
                <div className="mt-2 rounded-lg border border-teal-400/35 bg-[#111c29] p-3 text-xs leading-relaxed text-[#e6edf3]">
                  {redactionPreview.sanitized}
                </div>
                <div className="mt-2 flex flex-wrap gap-2 text-[11px]">
                  <span className="rounded bg-[#182738] px-2 py-0.5 font-mono text-teal-200">
                    4 fields vaulted
                  </span>
                  <span className="rounded bg-[#182738] px-2 py-0.5 font-mono text-teal-200">
                    {titlePreview.replacements + redactionPreview.replacements} inline scrubbed
                  </span>
                </div>
              </div>

              {/* Heuristic Sensitivity Scanner + Human Review Gate */}
              <div
                className={`rounded-lg border p-3 ${
                  heuristicFindings.length > 0
                    ? 'border-amber-400/50 bg-amber-500/12'
                    : 'border-emerald-400/35 bg-emerald-500/10'
                }`}
              >
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[#f1f5f9]">
                  {heuristicFindings.length > 0 ? (
                    <AlertTriangle className="h-4 w-4 text-amber-300" />
                  ) : (
                    <ShieldCheck className="h-4 w-4 text-emerald-300" />
                  )}
                  Heuristic Prose Scanner ({heuristicFindings.length} flagged)
                </div>
                {heuristicFindings.length === 0 ? (
                  <p className="mt-1 text-[11px] text-emerald-100">
                    No potential codenames, personal names, long numeric IDs, or high-entropy secrets detected in redacted prose.
                  </p>
                ) : (
                  <div className="mt-2 space-y-2">
                    <ul className="space-y-1 text-[11px] text-amber-100">
                      {heuristicFindings.map((f, idx) => (
                        <li key={`${f.kind}-${f.sample}-${idx}`} className="rounded bg-[#1d1609]/80 px-2 py-1">
                          <strong className="font-mono">{f.sample}</strong> — {f.message}
                        </li>
                      ))}
                    </ul>
                    <label className="flex cursor-pointer items-start gap-2 rounded border border-amber-400/40 bg-[#0b131d]/75 p-2 text-[11px] text-amber-50">
                      <input
                        type="checkbox"
                        checked={draft.privacyReviewConfirmed}
                        onChange={(e) => {
                          setDraft({ ...draft, privacyReviewConfirmed: e.target.checked });
                          if (errors.review) setErrors({ ...errors, review: '' });
                        }}
                        className="mt-0.5 h-3.5 w-3.5 rounded accent-amber-400"
                      />
                      <span>
                        I reviewed the flagged terms above and confirm they contain no classified codenames, personal data, or credentials.
                      </span>
                    </label>
                    {errors.review && (
                      <span role="alert" className="block text-[11px] font-semibold text-red-300">
                        {errors.review}
                      </span>
                    )}
                  </div>
                )}
              </div>

              <div className="rounded-lg border border-[#24364a] bg-[#111c29] p-3">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[#f1f5f9]">
                  <KeyRound className="h-4 w-4 text-sky-400" />
                  Server Signing & ECDH Envelopes
                </div>
                <p className="mt-1 text-[11px] text-[#a3b7cc]">
                  Signed with <span className="font-mono text-sky-200">{activeOrg.keyId}</span> (ECDSA P-256) and sealed individually via{' '}
                  <span className="font-mono text-teal-200">ECDH-P256 + AES-256-GCM</span> for authorised recipients.
                </p>
              </div>

              <div className="rounded-lg border border-orange-400/35 bg-orange-500/10 p-3">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-orange-100">
                  <AlertTriangle className="h-4 w-4 text-orange-300" />
                  Automated Blast-Radius Alerts ({partnersToWarn.length})
                </div>
                {partnersToWarn.length === 0 ? (
                  <p className="mt-1 text-[11px] text-[#e6edf3]">
                    No other supplier shares {selectedComponent.name}. Capsule seals for Coordination Centre only.
                  </p>
                ) : (
                  <ul className="mt-2 space-y-1.5">
                    {partnersToWarn.map((pid) => {
                      const org = getOrgById(orgs, pid);
                      const dep = selectedComponent.deployments.find((d) => d.supplierId === pid);
                      return (
                        <li key={pid} className="flex items-center justify-between rounded bg-[#0c141e]/90 px-2.5 py-1.5 text-xs">
                          <span className="font-medium text-[#f1f5f9]">
                            {org.shortName} · {org.name}
                          </span>
                          <span className="font-mono text-[11px] text-orange-200">
                            {dep?.unitCount ?? 1} units
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-[#24364a] pt-4">
              <button
                type="button"
                disabled={submitting}
                onClick={onClose}
                className="rounded-md border border-[#304660] bg-[#162333] px-4 py-2 text-xs font-semibold text-[#dbe6f2] hover:bg-[#1f3147] disabled:opacity-45"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center gap-2 rounded-md bg-teal-500 px-4 py-2 text-xs font-bold text-[#051318] transition hover:bg-teal-400 disabled:opacity-60"
              >
                <ShieldAlert className="h-4 w-4" />
                {submitting
                  ? 'Vaulting & Sealing…'
                  : state.isOffline
                    ? 'Create & Queue Capsule'
                    : 'Create Sealed Capsule'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
