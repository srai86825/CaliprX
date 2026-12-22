import { useEffect, useState } from 'react';
import { CheckCircle2, EyeOff, FolderX, Loader2, RefreshCw, X } from 'lucide-react';
import { previewScan, triggerSync } from '../api';
import type { AppConfig, PreviewScanResult, ValidationSummary, VersionIndex } from '../types';

interface SyncModalProps {
  config: AppConfig;
  open: boolean;
  onClose: () => void;
  onSynced: (index: VersionIndex, newVersionId: string) => void;
  onOpenValidation: () => void;
}

export function SyncModal({ config, open, onClose, onSynced, onOpenValidation }: SyncModalProps) {
  const [profile, setProfile] = useState(config.default_profile);
  const [label, setLabel] = useState('');
  const [preview, setPreview] = useState<PreviewScanResult | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resultSummary, setResultSummary] = useState<{
    name: string;
    validation: ValidationSummary;
    files: number;
    symbols: number;
    edges: number;
  } | null>(null);

  useEffect(() => {
    if (!open) {
      setResultSummary(null);
      setError(null);
      setLabel('');
      return;
    }
    let cancelled = false;
    setLoadingPreview(true);
    setError(null);
    previewScan(profile)
      .then((res) => {
        if (!cancelled) setPreview(res);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (!cancelled) setLoadingPreview(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, profile]);

  if (!open) return null;

  async function handleRunSync() {
    setSyncing(true);
    setError(null);
    try {
      const res = await triggerSync(profile, label);
      setResultSummary({
        name: res.manifest.name,
        validation: res.validation_summary,
        files: res.manifest.stats.files,
        symbols: res.manifest.stats.symbols,
        edges: res.manifest.stats.edges,
      });
      onSynced(res.index, res.manifest.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSyncing(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div className="w-full max-w-2xl max-h-[88vh] flex flex-col rounded-xl border border-zinc-700 bg-zinc-900 shadow-2xl">
        <div className="flex items-center justify-between border-b border-zinc-800 px-5 py-3.5">
          <div>
            <h2 className="text-sm font-semibold text-zinc-100">Sync Repository Snapshot</h2>
            <p className="font-mono-code text-[10px] text-zinc-500 mt-0.5 truncate max-w-md">
              {config.target_path}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {resultSummary ? (
            <div className="space-y-4">
              <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-4">
                <div className="flex items-center gap-2 text-sm font-semibold text-emerald-300">
                  <CheckCircle2 className="h-4 w-4" /> Snapshot Saved
                </div>
                <div className="mt-1 text-xs text-zinc-200">{resultSummary.name}</div>
                <div className="mt-2 font-mono-code text-xs text-zinc-300">
                  {resultSummary.files} files · {resultSummary.symbols} symbols · {resultSummary.edges} edges
                </div>
              </div>

              <div className="rounded-lg border border-zinc-800 bg-zinc-950/60 p-4 space-y-2">
                <div className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                  Post-Sync Validation Feedback
                </div>
                <div className="grid grid-cols-2 gap-2 text-xs font-mono-code">
                  <div className="rounded bg-zinc-900 px-3 py-2 border border-zinc-800">
                    File docstrings: <span className="text-zinc-100">{resultSummary.validation.file_doc_coverage_pct}%</span>
                  </div>
                  <div className="rounded bg-zinc-900 px-3 py-2 border border-zinc-800">
                    File @meta: <span className="text-zinc-100">{resultSummary.validation.file_meta_coverage_pct}%</span>
                  </div>
                  <div className="rounded bg-zinc-900 px-3 py-2 border border-zinc-800">
                    Symbol docstrings: <span className="text-zinc-100">{resultSummary.validation.symbol_doc_coverage_pct}%</span>
                  </div>
                  <div className="rounded bg-zinc-900 px-3 py-2 border border-zinc-800">
                    Symbol @meta: <span className="text-zinc-100">{resultSummary.validation.symbol_meta_coverage_pct}%</span>
                  </div>
                </div>
                <div className="text-xs text-zinc-400 pt-1">
                  Gaps: <span className="text-rose-300">{resultSummary.validation.symbols_missing_both} missing both</span> ·{' '}
                  <span className="text-amber-300">{resultSummary.validation.symbols_docstring_only} docstring-only</span> ·{' '}
                  <span className="text-sky-300">{resultSummary.validation.symbols_meta_only} @meta-only</span> ·{' '}
                  <span className="text-amber-300">{resultSummary.validation.malformed_count} malformed</span>
                </div>
              </div>
            </div>
          ) : (
            <>
              {/* Profile Selector */}
              <div className="space-y-2">
                <label className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                  Scan Profile
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {Object.entries(config.profiles).map(([key, prof]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setProfile(key)}
                      className={`rounded-lg border p-3 text-left transition ${
                        profile === key
                          ? 'border-indigo-500/50 bg-indigo-500/15'
                          : 'border-zinc-800 bg-zinc-950/60 hover:border-zinc-700'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-zinc-100">{prof.label}</span>
                        <span className="font-mono-code text-[10px] text-zinc-500">{key}</span>
                      </div>
                      <p className="mt-1 text-[11px] leading-snug text-zinc-400">{prof.description}</p>
                    </button>
                  ))}
                </div>
              </div>

              {/* Optional Name */}
              <div className="space-y-1.5">
                <label htmlFor="sync-snapshot-name" className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                  Snapshot Name (optional)
                </label>
                <input
                  id="sync-snapshot-name"
                  name="snapshotName"
                  type="text"
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                  placeholder="e.g. Before refactor, After annotating api/service.py..."
                  className="w-full rounded-md border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 placeholder-zinc-500 focus:border-indigo-500 focus:outline-none"
                />
              </div>

              {/* Live Ignore / Skip Preview */}
              <div className="rounded-lg border border-zinc-800 bg-zinc-950/60 p-3.5 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                    Scan Scope &amp; Ignored Preview
                  </span>
                  {loadingPreview && <Loader2 className="h-3.5 w-3.5 animate-spin text-zinc-400" />}
                </div>

                {preview && (
                  <>
                    <div className="grid grid-cols-3 gap-2 text-center font-mono-code text-xs">
                      <div className="rounded border border-emerald-500/25 bg-emerald-500/10 py-2">
                        <div className="text-lg font-semibold text-emerald-300">{preview.included_count}</div>
                        <div className="text-[10px] text-zinc-400">files to scan</div>
                      </div>
                      <div className="rounded border border-zinc-800 bg-zinc-900 py-2">
                        <div className="text-lg font-semibold text-zinc-200">{preview.ignored_dirs.length}</div>
                        <div className="text-[10px] text-zinc-400">ignored dirs</div>
                      </div>
                      <div className="rounded border border-amber-500/25 bg-amber-500/10 py-2">
                        <div className="text-lg font-semibold text-amber-300">{preview.ignored_by_profile_count}</div>
                        <div className="text-[10px] text-zinc-400">outside profile</div>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center gap-1.5 text-[11px] font-medium text-zinc-300">
                        <FolderX className="h-3.5 w-3.5 text-zinc-500" />
                        Directories skipped by <code>.docignore</code> ({preview.ignored_dirs.length})
                      </div>
                      <div className="max-h-36 overflow-y-auto rounded border border-zinc-800 bg-zinc-950 p-2 font-mono-code text-[10px] text-zinc-400 space-y-1">
                        {preview.ignored_dirs.map((d) => (
                          <div key={d.path} className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-0.5 sm:gap-3 min-w-0">
                            <span className="truncate font-medium text-zinc-200 min-w-0" title={d.path}>
                              {d.path}
                            </span>
                            <span className="truncate text-zinc-500 sm:max-w-[48%] shrink-0 text-left sm:text-right" title={d.rule}>
                              {d.rule}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>

                    {preview.ignored_by_profile_count > 0 && (
                      <div className="space-y-1.5">
                        <div className="flex items-center gap-1.5 text-[11px] font-medium text-zinc-300">
                          <EyeOff className="h-3.5 w-3.5 text-amber-400" />
                          Skipped by profile filter ({preview.ignored_by_profile_count} files — switch to Full Repo to include)
                        </div>
                        <div className="max-h-24 overflow-y-auto rounded border border-zinc-800 bg-zinc-950 p-2 font-mono-code text-[10px] text-zinc-500 space-y-0.5">
                          {preview.ignored_by_profile.slice(0, 30).map((f) => (
                            <div key={f} className="truncate">{f}</div>
                          ))}
                          {preview.ignored_by_profile_count > 30 && (
                            <div className="text-zinc-600">...and {preview.ignored_by_profile_count - 30} more</div>
                          )}
                        </div>
                      </div>
                    )}

                    <div className="space-y-1">
                      <div className="text-[11px] font-medium text-zinc-400">
                        Active <code>.docignore</code> regex rules ({preview.ignore_rules.length})
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {preview.ignore_rules.map((r) => (
                          <span
                            key={r.line}
                            className="rounded border border-zinc-800 bg-zinc-900 px-1.5 py-0.5 font-mono-code text-[9px] text-zinc-400"
                          >
                            {r.pattern}
                          </span>
                        ))}
                      </div>
                    </div>
                  </>
                )}
              </div>
            </>
          )}

          {error && (
            <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200">
              {error}
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-zinc-800 px-5 py-3">
          {resultSummary ? (
            <>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenValidation();
                }}
                className="rounded-md border border-indigo-500/40 bg-indigo-500/20 px-3 py-1.5 text-xs font-medium text-indigo-200 hover:bg-indigo-500/30"
              >
                Open Validation Report
              </button>
              <button
                type="button"
                onClick={onClose}
                className="rounded-md border border-zinc-700 bg-zinc-800 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-700"
              >
                Done
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={onClose}
                className="rounded-md border border-zinc-700 bg-zinc-800 px-3 py-1.5 text-xs font-medium text-zinc-300 hover:bg-zinc-700"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={syncing}
                onClick={handleRunSync}
                className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-60"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
                {syncing ? 'Scanning...' : 'Run Sync'}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
