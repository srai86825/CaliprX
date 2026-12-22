import { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, EyeOff, FolderX, Loader2, RefreshCw, X } from 'lucide-react';
import { previewScan, triggerSync } from '../api';
import type { AppConfig, LlmStatus, PreviewScanResult, ValidationSummary, VersionIndex } from '../types';

interface SyncModalProps {
  config: AppConfig;
  open: boolean;
  autoRun?: boolean;
  onClose: () => void;
  onSynced: (index: VersionIndex, newUuid: string) => void;
  onOpenValidation: () => void;
}

export function SyncModal({ config, open, autoRun = false, onClose, onSynced, onOpenValidation }: SyncModalProps) {
  const [profile, setProfile] = useState(config.default_profile || Object.keys(config.profiles)[0] || 'full-repo');
  const [label, setLabel] = useState('');
  const [preview, setPreview] = useState<PreviewScanResult | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resultSummary, setResultSummary] = useState<{
    name: string;
    uuid: string;
    validation: ValidationSummary;
    llmStatus?: LlmStatus;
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
    if (autoRun) {
      handleRunSync();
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, profile, autoRun]);

  if (!open) return null;

  async function handleRunSync() {
    setSyncing(true);
    setError(null);
    try {
      const res = await triggerSync(profile, label);
      const newRef = res.manifest.uuid || res.manifest.id;
      setResultSummary({
        name: res.manifest.name,
        uuid: newRef,
        validation: res.validation_summary,
        llmStatus: res.llm_status,
        files: res.manifest.stats.files,
        symbols: res.manifest.stats.symbols,
        edges: res.manifest.stats.edges,
      });
      onSynced(res.index, newRef);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSyncing(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className="cm-pop w-full max-w-2xl max-h-[88vh] flex flex-col rounded-xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="flex items-center justify-between px-5 py-3.5"
          style={{ borderBottom: '1px solid var(--border)' }}
        >
          <div className="min-w-0">
            <h2 className="text-sm font-semibold" style={{ color: 'var(--text)' }}>
              Sync Repository Snapshot
            </h2>
            <p className="font-mono-code text-[10px] mt-0.5 truncate max-w-md" style={{ color: 'var(--text-muted)' }}>
              {config.target_path}
            </p>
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

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {syncing && autoRun && !resultSummary ? (
            <div className="flex flex-col items-center justify-center py-12 gap-3 text-center">
              <Loader2 className="h-7 w-7 animate-spin" style={{ color: 'var(--accent)' }} />
              <div className="text-sm font-semibold" style={{ color: 'var(--text)' }}>
                Scanning repository &amp; validating annotations...
              </div>
              <p className="text-xs max-w-sm" style={{ color: 'var(--text-muted)' }}>
                Building file map, AST call graph, entrypoints, and snapshot UUID.
              </p>
            </div>
          ) : resultSummary ? (
            <div className="space-y-4">
              <div
                className="rounded-lg p-4"
                style={{ background: 'var(--teal-soft)', border: '1px solid var(--teal-border)' }}
              >
                <div className="flex items-center gap-2 text-sm font-semibold" style={{ color: 'var(--teal)' }}>
                  <CheckCircle2 className="h-4 w-4" /> Snapshot Saved
                </div>
                <div className="mt-1 text-xs font-medium" style={{ color: 'var(--text)' }}>
                  {resultSummary.name}
                </div>
                <div className="mt-1 font-mono-code text-[10px]" style={{ color: 'var(--text-muted)' }}>
                  UUID: {resultSummary.uuid}
                </div>
                <div className="mt-2 font-mono-code text-xs" style={{ color: 'var(--text-secondary)' }}>
                  {resultSummary.files} files · {resultSummary.symbols} symbols · {resultSummary.edges} edges
                </div>
              </div>

              {resultSummary.llmStatus && !resultSummary.llmStatus.configured && (
                <div
                  className="flex items-start gap-2 rounded-lg p-3 text-xs"
                  style={{ background: 'var(--high-soft)', border: '1px solid var(--high-border)', color: 'var(--high)' }}
                >
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                  <div>
                    <strong>Sync completed without AI guide credentials.</strong>{' '}
                    {resultSummary.llmStatus.message}
                  </div>
                </div>
              )}

              <div
                className="rounded-lg p-4 space-y-2"
                style={{ background: 'var(--surface-sunk)', border: '1px solid var(--border)' }}
              >
                <div className="text-[10px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                  Post-Sync Validation Feedback
                </div>
                <div className="grid grid-cols-2 gap-2 text-xs font-mono-code">
                  <div className="rounded px-3 py-2" style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}>
                    File docstrings: <strong>{resultSummary.validation.file_doc_coverage_pct}%</strong>
                  </div>
                  <div className="rounded px-3 py-2" style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}>
                    File @meta: <strong>{resultSummary.validation.file_meta_coverage_pct}%</strong>
                  </div>
                  <div className="rounded px-3 py-2" style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}>
                    Symbol docstrings: <strong>{resultSummary.validation.symbol_doc_coverage_pct}%</strong>
                  </div>
                  <div className="rounded px-3 py-2" style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}>
                    Symbol @meta: <strong>{resultSummary.validation.symbol_meta_coverage_pct}%</strong>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <>
              <div className="space-y-2">
                <span className="text-[10px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                  Scan Profile
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {Object.entries(config.profiles).map(([key, prof]) => {
                    const active = profile === key;
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setProfile(key)}
                        style={
                          active
                            ? { background: 'var(--accent-soft)', borderColor: 'var(--accent-border)' }
                            : { background: 'var(--surface-sunk)', borderColor: 'var(--border)' }
                        }
                        className="rounded-lg border p-3 text-left transition hover:border-[var(--border-strong)]"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold" style={{ color: 'var(--text)' }}>
                            {prof.label}
                          </span>
                          <span className="font-mono-code text-[10px]" style={{ color: active ? 'var(--accent)' : 'var(--text-muted)' }}>
                            {key}
                          </span>
                        </div>
                        <p className="mt-1 text-[11px] leading-snug" style={{ color: 'var(--text-secondary)' }}>
                          {prof.description}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="sync-snapshot-name"
                  className="text-[10px] font-semibold uppercase tracking-wider"
                  style={{ color: 'var(--text-muted)' }}
                >
                  Snapshot Name (optional)
                </label>
                <input
                  id="sync-snapshot-name"
                  name="snapshotName"
                  type="text"
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                  placeholder="e.g. Before refactor, After annotating api/service.py..."
                  className="cm-input w-full rounded-md px-3 py-2 text-xs"
                />
              </div>

              <div
                className="rounded-lg p-3.5 space-y-3"
                style={{ background: 'var(--surface-sunk)', border: '1px solid var(--border)' }}
              >
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                    Scan Scope &amp; Ignored Preview
                  </span>
                  {loadingPreview && <Loader2 className="h-3.5 w-3.5 animate-spin" style={{ color: 'var(--text-muted)' }} />}
                </div>

                {preview && (
                  <>
                    <div className="grid grid-cols-3 gap-2 text-center font-mono-code text-xs">
                      <div className="rounded-md py-2" style={{ background: 'var(--teal-soft)', border: '1px solid var(--teal-border)' }}>
                        <div className="text-lg font-semibold" style={{ color: 'var(--teal)' }}>{preview.included_count}</div>
                        <div className="text-[10px]" style={{ color: 'var(--text-secondary)' }}>files to scan</div>
                      </div>
                      <div className="rounded-md py-2" style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}>
                        <div className="text-lg font-semibold" style={{ color: 'var(--text)' }}>{preview.ignored_dirs.length}</div>
                        <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>ignored dirs</div>
                      </div>
                      <div className="rounded-md py-2" style={{ background: 'var(--high-soft)', border: '1px solid var(--high-border)' }}>
                        <div className="text-lg font-semibold" style={{ color: 'var(--high)' }}>{preview.ignored_by_profile_count}</div>
                        <div className="text-[10px]" style={{ color: 'var(--text-secondary)' }}>outside profile</div>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center gap-1.5 text-[11px] font-medium" style={{ color: 'var(--text)' }}>
                        <FolderX className="h-3.5 w-3.5" style={{ color: 'var(--text-muted)' }} />
                        Directories skipped by <code>.docignore</code> ({preview.ignored_dirs.length})
                      </div>
                      <div
                        className="max-h-36 overflow-y-auto rounded p-2 font-mono-code text-[10px] space-y-1"
                        style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}
                      >
                        {preview.ignored_dirs.map((d) => (
                          <div key={d.path} className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-0.5 sm:gap-3 min-w-0">
                            <span className="truncate font-medium min-w-0" style={{ color: 'var(--text)' }} title={d.path}>
                              {d.path}
                            </span>
                            <span className="truncate sm:max-w-[48%] shrink-0 sm:text-right" style={{ color: 'var(--text-muted)' }} title={d.rule}>
                              {d.rule}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>

                    {preview.ignored_by_profile_count > 0 && (
                      <div className="space-y-1.5">
                        <div className="flex items-center gap-1.5 text-[11px] font-medium" style={{ color: 'var(--text)' }}>
                          <EyeOff className="h-3.5 w-3.5" style={{ color: 'var(--high)' }} />
                          Skipped by profile filter ({preview.ignored_by_profile_count} files)
                        </div>
                        <div
                          className="max-h-24 overflow-y-auto rounded p-2 font-mono-code text-[10px] space-y-0.5"
                          style={{ background: 'var(--surface)', border: '1px solid var(--border)', color: 'var(--text-muted)' }}
                        >
                          {preview.ignored_by_profile.slice(0, 30).map((f) => (
                            <div key={f} className="truncate">{f}</div>
                          ))}
                        </div>
                      </div>
                    )}
                  </>
                )}
              </div>
            </>
          )}

          {error && (
            <div
              className="rounded-lg p-3 text-xs"
              style={{ background: 'var(--critical-soft)', border: '1px solid var(--critical-border)', color: 'var(--critical)' }}
            >
              {error}
            </div>
          )}
        </div>

        <div
          className="flex items-center justify-end gap-2 px-5 py-3"
          style={{ borderTop: '1px solid var(--border)', background: 'var(--surface-sunk)' }}
        >
          {resultSummary ? (
            <>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenValidation();
                }}
                className="cm-btn-accent rounded-md px-3 py-1.5 text-xs"
              >
                Open Validation Report
              </button>
              <button type="button" onClick={onClose} className="cm-btn rounded-md px-3 py-1.5 text-xs font-medium">
                Done
              </button>
            </>
          ) : (
            <>
              <button type="button" onClick={onClose} className="cm-btn rounded-md px-3 py-1.5 text-xs font-medium">
                Cancel
              </button>
              <button
                type="button"
                disabled={syncing}
                onClick={handleRunSync}
                className="cm-btn-accent inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs"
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
