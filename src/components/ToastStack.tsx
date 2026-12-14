import React from 'react';
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';
import { useRakshaMesh } from '../state/store';

export const ToastStack: React.FC = () => {
  const { toasts, dismissToast } = useRakshaMesh();

  if (toasts.length === 0) return null;

  return (
    <div
      className="fixed bottom-4 right-4 z-[60] flex w-full max-w-sm flex-col gap-2 px-4 sm:px-0 no-print"
      aria-live="polite"
      aria-atomic="false"
    >
      {toasts.map((t) => {
        const style =
          t.kind === 'success'
            ? 'border-emerald-500/45 bg-[#0c1f1c] text-emerald-50'
            : t.kind === 'error'
              ? 'border-red-500/50 bg-[#251014] text-red-50'
              : t.kind === 'warning'
                ? 'border-amber-500/45 bg-[#231a0d] text-amber-50'
                : 'border-sky-500/45 bg-[#0d1c2b] text-sky-50';

        const icon =
          t.kind === 'success' ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
          ) : t.kind === 'error' ? (
            <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
          ) : t.kind === 'warning' ? (
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
          ) : (
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-sky-300" />
          );

        return (
          <div
            key={t.id}
            role="status"
            className={`flex items-start gap-2.5 rounded-lg border px-3.5 py-3 shadow-2xl backdrop-blur ${style}`}
          >
            {icon}
            <div className="min-w-0 flex-1">
              <div className="text-xs font-semibold leading-snug">{t.title}</div>
              {t.description && (
                <p className="mt-0.5 text-[11px] leading-snug opacity-85">{t.description}</p>
              )}
            </div>
            <button
              type="button"
              onClick={() => dismissToast(t.id)}
              className="rounded p-0.5 opacity-75 hover:opacity-100"
              aria-label="Dismiss notification"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
};
