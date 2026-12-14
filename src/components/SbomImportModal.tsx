import React, { useEffect, useState } from 'react';
import { FileUp, Sparkles, X } from 'lucide-react';

const SAMPLE_CYCLONEDX = JSON.stringify(
  {
    bomFormat: 'CycloneDX',
    specVersion: '1.5',
    serialNumber: 'SBOM-DEMO-CDX-2026-01',
    components: [
      {
        type: 'firmware',
        name: 'VectorLink FPGA Loader',
        version: 'v1.2.0',
        group: 'FPGA / Boot Subsystems',
        'bom-ref': 'SBOM-VLINK-120-A9',
        description: 'Synthetic CycloneDX 1.5 sample component uploaded via RakshaMesh SBOM importer.',
        hashes: [
          {
            alg: 'SHA-256',
            content: '6b86b273ff34fce19d6b804eff5a3f5747ada4eaa22f1d49c01e52ddb7875b4b',
          },
        ],
      },
    ],
  },
  null,
  2,
);

interface SbomImportModalProps {
  open: boolean;
  onClose: () => void;
  onImport: (doc: Record<string, unknown>) => Promise<void>;
}

export const SbomImportModal: React.FC<SbomImportModalProps> = ({ open, onClose, onImport }) => {
  const [rawJson, setRawJson] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !loading) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, loading, onClose]);

  if (!open) return null;

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 512 * 1024) {
      setError('SBOM file exceeds 512 KB prototype upload limit.');
      return;
    }
    const text = await file.text();
    setRawJson(text);
    setError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(rawJson) as Record<string, unknown>;
    } catch {
      setError('Invalid JSON. Upload or paste a valid CycloneDX 1.5 or SPDX 2.3 JSON document.');
      return;
    }
    setLoading(true);
    try {
      await onImport(parsed);
      setRawJson('');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'SBOM import failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-[2px] no-print"
      role="dialog"
      aria-modal="true"
      aria-label="Import CycloneDX or SPDX SBOM"
      onClick={() => {
        if (!loading) onClose();
      }}
    >
      <div
        className="w-full max-w-2xl rounded-xl border border-[#2f4763] bg-[#0f1722] p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <FileUp className="h-5 w-5 text-sky-300" />
            <div>
              <h2 className="text-base font-bold text-[#f1f5f9]">
                Import SBOM JSON (CycloneDX 1.5 / SPDX 2.3)
              </h2>
              <p className="text-xs text-[#a3b7cc]">
                Validated server-side with prototype-pollution rejection and 512 KB size limit.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-[#a3b7cc] hover:bg-[#1c2b3d] hover:text-white"
            aria-label="Close SBOM import dialog"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="mt-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-md border border-[#304660] bg-[#142030] px-3 py-1.5 text-xs font-semibold text-[#f1f5f9] hover:bg-[#1d2e44]">
              <FileUp className="h-3.5 w-3.5 text-teal-300" />
              Choose JSON file
              <input type="file" accept=".json,application/json" onChange={(e) => void handleFile(e)} className="hidden" />
            </label>
            <button
              type="button"
              onClick={() => {
                setRawJson(SAMPLE_CYCLONEDX);
                setError(null);
              }}
              className="inline-flex items-center gap-1 text-xs font-semibold text-teal-200 hover:text-white"
            >
              <Sparkles className="h-3.5 w-3.5" />
              Load sample CycloneDX 1.5
            </button>
          </div>

          <textarea
            rows={10}
            value={rawJson}
            onChange={(e) => setRawJson(e.target.value)}
            placeholder='{"bomFormat": "CycloneDX", "specVersion": "1.5", "components": [...]}'
            className="w-full rounded-md border border-[#2c4057] bg-[#0b131d] p-3 font-mono text-xs text-[#f1f5f9] placeholder-[#8fa3b8] focus:border-teal-400"
          />

          {error && (
            <div role="alert" className="rounded-md border border-red-400/45 bg-red-500/15 px-3 py-2 text-xs text-red-100">
              {error}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-md border border-[#304660] bg-[#162333] px-4 py-2 text-xs font-semibold text-[#e6edf3] hover:bg-[#1f3147]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={loading || !rawJson.trim()}
              className="rounded-md bg-teal-500 px-4 py-2 text-xs font-bold text-[#041418] hover:bg-teal-400 disabled:opacity-50"
            >
              {loading ? 'Validating & Importing…' : 'Import into Registry'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
