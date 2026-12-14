import React, { useEffect, useState } from 'react';
import { KeyRound, Lock, ShieldCheck, X } from 'lucide-react';
import type { OrgId, Organisation } from '../types/domain';
import { LogoMark } from './Badges';

const DEMO_CREDS: Record<OrgId, string> = {
  'cc-01': 'raksha-demo-cc',
  'sup-a': 'raksha-demo-a',
  'sup-b': 'raksha-demo-b',
  'sup-c': 'raksha-demo-c',
};

interface AuthModalProps {
  open: boolean;
  canClose: boolean;
  orgs: Organisation[];
  initialOrgId?: OrgId;
  onLogin: (orgId: OrgId, password: string) => Promise<void>;
  onClose: () => void;
}

export const AuthModal: React.FC<AuthModalProps> = ({
  open,
  canClose,
  orgs,
  initialOrgId,
  onLogin,
  onClose,
}) => {
  const [selectedOrgId, setSelectedOrgId] = useState<OrgId>(initialOrgId ?? 'cc-01');
  const [password, setPassword] = useState(DEMO_CREDS[initialOrgId ?? 'cc-01']);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const nextOrg = initialOrgId ?? 'cc-01';
    setSelectedOrgId(nextOrg);
    setPassword(DEMO_CREDS[nextOrg]);
    setError(null);
  }, [open, initialOrgId]);

  useEffect(() => {
    if (!open || !canClose) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, canClose, onClose]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      await onLogin(selectedOrgId, password);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-[#060b10]/90 p-4 backdrop-blur-sm no-print"
      role="dialog"
      aria-modal="true"
      aria-label="Authenticate Organisation Session"
      onClick={() => {
        if (canClose && !loading) onClose();
      }}
    >
      <div
        className="w-full max-w-lg rounded-xl border border-[#2f4763] bg-[#0f1722] p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <LogoMark className="h-9 w-9 shrink-0" />
            <div>
              <h2 className="text-lg font-bold text-[#f1f5f9]">
                {canClose ? 'Switch Authenticated Session' : 'Sign In to RakshaMesh'}
              </h2>
              <p className="text-xs text-[#a3b7cc]">
                Server-verified <span className="font-mono text-teal-200">scrypt</span> +{' '}
                <span className="font-mono text-sky-200">HttpOnly SameSite=Strict</span> session cookie
              </p>
            </div>
          </div>
          {canClose && (
            <button
              type="button"
              onClick={onClose}
              className="rounded p-1 text-[#a3b7cc] hover:bg-[#1c2b3d] hover:text-white"
              aria-label="Close sign-in dialog"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="mt-5 space-y-4">
          <div className="grid gap-2 sm:grid-cols-2">
            {orgs.map((org) => {
              const active = selectedOrgId === org.id;
              return (
                <button
                  key={org.id}
                  type="button"
                  onClick={() => {
                    setSelectedOrgId(org.id);
                    setPassword(DEMO_CREDS[org.id]);
                    setError(null);
                  }}
                  className={`rounded-lg border p-3 text-left transition ${
                    active
                      ? 'border-teal-400/75 bg-teal-500/14'
                      : 'border-[#25364a] bg-[#0b131d] hover:border-[#3c5674]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#f1f5f9]">{org.shortName}</span>
                    <span className="font-mono text-[10px] font-semibold text-teal-200">
                      {org.code}
                    </span>
                  </div>
                  <div className="mt-0.5 text-[11px] text-[#a3b7cc]">{org.name}</div>
                </button>
              );
            })}
          </div>

          <label className="block">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#a3b7cc]">
              <KeyRound className="h-3.5 w-3.5 text-sky-300" />
              Organisation Passcode (Unclassified Demo Credential)
            </span>
            <input
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="mt-1.5 w-full rounded-md border border-[#2c4057] bg-[#0b131d] px-3 py-2 font-mono text-sm text-[#f1f5f9] focus:border-teal-400"
            />
          </label>

          <div className="rounded-lg border border-[#23364b] bg-[#0b131d] p-3 text-[11px] leading-relaxed text-[#a3b7cc]">
            <div className="flex items-center gap-1.5 font-semibold text-[#f1f5f9]">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-300" />
              Real RBAC & Encrypted Enclave Enforcement
            </div>
            <p className="mt-1">
              Raw originator fields never leave the server&apos;s <strong className="text-[#e6edf3]">AES-256-GCM</strong> vault. Attempting to read another supplier&apos;s enclave returns <code className="font-mono text-amber-200">HTTP 403</code>. Demo passcodes are pre-filled per selected org for hackathon judging.
            </p>
          </div>

          {error && (
            <div role="alert" className="rounded-md border border-red-400/45 bg-red-500/15 px-3 py-2 text-xs text-red-100">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="flex w-full items-center justify-center gap-2 rounded-md bg-teal-500 px-4 py-2.5 text-sm font-bold text-[#041418] transition hover:bg-teal-400 disabled:opacity-60"
          >
            <Lock className="h-4 w-4" />
            {loading ? 'Authenticating session…' : `Sign In as ${orgs.find((o) => o.id === selectedOrgId)?.shortName ?? selectedOrgId}`}
          </button>
        </form>
      </div>
    </div>
  );
};
