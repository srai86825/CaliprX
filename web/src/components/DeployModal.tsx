import { useState } from 'react';
import { AlertTriangle, Check, CheckCircle2, Copy, Loader2, Rocket, ShieldAlert, X } from 'lucide-react';
import { exportSiteBundle } from '../api';
import type { LlmStatus, ManifestData } from '../types';

interface DeployModalProps {
  open: boolean;
  manifest: ManifestData | null;
  llmStatus?: LlmStatus;
  onClose: () => void;
}

function CopyCmd({ cmd }: { cmd: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div
      className="flex items-center justify-between gap-2 rounded-md px-3 py-2 font-mono-code text-[11px]"
      style={{ background: 'var(--code-bg)', color: 'var(--code-text)', border: '1px solid var(--border)' }}
    >
      <code className="overflow-x-auto whitespace-nowrap flex-1 min-w-0 code-dark-scroll">{cmd}</code>
      <button
        type="button"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(cmd);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          } catch {
            // ignore
          }
        }}
        className="shrink-0 rounded p-1 text-zinc-400 hover:bg-white/10 hover:text-white"
        title="Copy command"
      >
        {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
      </button>
    </div>
  );
}

export function DeployModal({ open, manifest, llmStatus, onClose }: DeployModalProps) {
  const [exporting, setExporting] = useState(false);
  const [exported, setExported] = useState<{ out_dir: string; count: number } | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const snapRef = manifest?.uuid || manifest?.id || '';

  async function handleExport() {
    setExporting(true);
    setError(null);
    try {
      const res = await exportSiteBundle(snapRef ? [snapRef] : undefined);
      setExported({ out_dir: res.out_dir, count: res.count });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setExporting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className="cm-pop w-full max-w-xl max-h-[90vh] flex flex-col rounded-xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          className="flex items-center justify-between px-5 py-4"
          style={{ borderBottom: '1px solid var(--border)' }}
        >
          <div className="flex items-center gap-2.5">
            <Rocket className="h-4 w-4" style={{ color: 'var(--accent)' }} />
            <div>
              <h2 className="text-sm font-semibold" style={{ color: 'var(--text)' }}>
                Deploy Static Snapshot
              </h2>
              <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                {manifest ? `Bundle "${manifest.name}" for Vercel, Netlify, or Cloudflare Pages` : 'Export read-only site with zero backend required'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 hover:bg-[var(--surface-hover)]"
            style={{ color: 'var(--text-muted)' }}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* Security Warning */}
          <div
            className="flex items-start gap-2.5 rounded-lg p-3 text-xs leading-relaxed"
            style={{ background: 'var(--critical-soft)', border: '1px solid var(--critical-border)', color: 'var(--critical)' }}
          >
            <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" />
            <div>
              <strong>Public by default:</strong> Static deployments expose your file map, symbols, docstrings, and call graph. For private codebases, <strong>always put the URL behind auth</strong> (Cloudflare Zero Trust, Vercel Password Protection, or Tailscale).
            </div>
          </div>

          {/* Step 1 */}
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-semibold" style={{ color: 'var(--text)' }}>
              <span
                className="flex h-5 w-5 items-center justify-center rounded-full font-mono-code text-[10px] font-bold"
                style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}
              >
                1
              </span>
              Optional: Generate the AI Guide before exporting
            </div>
            <p className="pl-7 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
              Static hosting has no Python backend, so generate the Guide locally first if you want the Guide tab populated.
            </p>
            {llmStatus && !llmStatus.configured && (
              <div
                className="ml-7 flex items-center gap-1.5 rounded px-2.5 py-1.5 text-[11px]"
                style={{ background: 'var(--high-soft)', border: '1px solid var(--high-border)', color: 'var(--high)' }}
              >
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                {llmStatus.message}
              </div>
            )}
            <div className="pl-7">
              <CopyCmd cmd="uvx caliprx guide" />
            </div>
          </div>

          {/* Step 2 */}
          <div className="space-y-2">
            <div className="flex items-center gap-2 text-xs font-semibold" style={{ color: 'var(--text)' }}>
              <span
                className="flex h-5 w-5 items-center justify-center rounded-full font-mono-code text-[10px] font-bold"
                style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}
              >
                2
              </span>
              Export the deployable folder (UI + snapshot data + vercel.json)
            </div>
            <div className="pl-7 space-y-2">
              <button
                type="button"
                disabled={exporting}
                onClick={handleExport}
                className="cm-btn-accent inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs"
              >
                {exporting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Rocket className="h-3.5 w-3.5" />}
                {exporting ? 'Exporting...' : 'Export Current Snapshot Now'}
              </button>
              {exported && (
                <div
                  className="flex items-start gap-2 rounded-lg p-2.5 text-[11px]"
                  style={{ background: 'var(--teal-soft)', border: '1px solid var(--teal-border)', color: 'var(--teal)' }}
                >
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                  <div className="min-w-0 break-all">
                    Exported {exported.count} snapshot(s) to <strong className="font-mono-code">{exported.out_dir}</strong>
                  </div>
                </div>
              )}
              {error && (
                <div className="text-[11px]" style={{ color: 'var(--critical)' }}>
                  {error}
                </div>
              )}
              <CopyCmd cmd={`uvx caliprx export${snapRef ? ` --version ${snapRef}` : ''} --out caliprx-site`} />
            </div>
          </div>

          {/* Step 3 */}
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-semibold" style={{ color: 'var(--text)' }}>
              <span
                className="flex h-5 w-5 items-center justify-center rounded-full font-mono-code text-[10px] font-bold"
                style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}
              >
                3
              </span>
              Deploy to Vercel (or Netlify / Cloudflare Pages)
            </div>
            <div className="pl-7 space-y-1.5">
              <CopyCmd cmd={exported ? `cd "${exported.out_dir}" && npx vercel --prod` : 'cd caliprx-site && npx vercel --prod'} />
              <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                Zero build step needed — the exported folder already includes <code>index.html</code>, assets, <code>static-data/</code>, and <code>vercel.json</code> SPA rewrites.
              </p>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div
          className="flex items-center justify-end px-5 py-3"
          style={{ borderTop: '1px solid var(--border)', background: 'var(--surface-sunk)' }}
        >
          <button type="button" onClick={onClose} className="cm-btn rounded-md px-3.5 py-1.5 text-xs font-medium">
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
