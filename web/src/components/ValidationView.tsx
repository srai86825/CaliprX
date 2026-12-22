import { useState } from 'react';
import { AlertTriangle, Check, Copy, FileCode2, ShieldAlert } from 'lucide-react';
import type { ValidationFileEntry, ValidationReport } from '../types';

interface ValidationViewProps {
  report: ValidationReport;
  onOpenFile: (path: string) => void;
}

function buildFilePrompt(entry: ValidationFileEntry): string {
  const missingLines: string[] = [];
  if (!entry.module_has_docstring && !entry.module_has_meta) {
    missingLines.push('- Module header: missing BOTH docstring and @meta');
  } else if (!entry.module_has_docstring) {
    missingLines.push('- Module header: missing docstring');
  } else if (!entry.module_has_meta) {
    missingLines.push('- Module header: docstring present, missing @meta');
  }
  for (const item of entry.issues) {
    const label =
      item.status === 'missing_both'
        ? 'missing docstring + @meta'
        : item.status === 'docstring_only'
          ? 'docstring only (missing @meta)'
          : '@meta only (missing docstring)';
    missingLines.push(`- L${item.line} ${item.kind} ${item.qualname}: ${label}`);
  }
  for (const m of entry.malformed) {
    missingLines.push(`- L${m.line} MALFORMED @meta: ${m.error}`);
  }
  return `Annotate \`${entry.path}\` for callmark without changing any runtime logic.

Missing items reported by validator:
${missingLines.join('\n') || '- All items complete!'}

Rules:
- Keep/add a concise top-of-file module docstring with \`@meta\` (priority, role, tags).
- Add docstrings + \`@meta\` blocks only where needed (do not overwrite good existing prose — enhance it with \`@meta\`).
- Allowed \`priority\`: critical | high | normal | low | noise
- Allowed \`role\`: entrypoint | orchestrator | stage | adapter | model | helper | transform | io | telemetry
- Place \`@meta\` inside docstrings (preferred) or as \`# @meta key=value\` comments directly above definitions. No runtime imports or decorators.
- Re-run \`python3 scanner/validator.py --config config.json --file ${entry.path}\` when finished.`;
}

function CoverageBar({ pct }: { pct: number }) {
  const color = pct >= 80 ? 'bg-emerald-500' : pct >= 40 ? 'bg-amber-500' : 'bg-rose-500';
  return (
    <div className="flex items-center gap-2">
      <div className="h-1.5 w-20 overflow-hidden rounded-full bg-zinc-800">
        <div className={`h-full rounded-full ${color}`} style={{ width: `${Math.min(100, pct)}%` }} />
      </div>
      <span className="w-10 text-right font-mono-code text-[11px] text-zinc-300">{pct.toFixed(0)}%</span>
    </div>
  );
}

export function ValidationView({ report, onOpenFile }: ValidationViewProps) {
  const [filter, setFilter] = useState<'all' | 'gaps' | 'missing_both' | 'doc_only' | 'meta_only'>('gaps');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [expandedFile, setExpandedFile] = useState<string | null>(null);

  const s = report.summary;

  const filteredFiles = report.per_file.filter((f) => {
    if (filter === 'all') return true;
    if (filter === 'missing_both') return f.missing_both > 0 || (!f.module_has_docstring && !f.module_has_meta);
    if (filter === 'doc_only') return f.docstring_only > 0 || (f.module_has_docstring && !f.module_has_meta);
    if (filter === 'meta_only') return f.meta_only > 0 || (!f.module_has_docstring && f.module_has_meta);
    return (
      f.missing_both > 0 ||
      f.docstring_only > 0 ||
      f.meta_only > 0 ||
      !f.module_has_docstring ||
      !f.module_has_meta ||
      f.malformed.length > 0
    );
  });

  async function copyPrompt(id: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // ignore clipboard errors
    }
  }

  return (
    <div className="h-full overflow-y-auto p-6 space-y-6">
      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-4">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">File Docstrings</div>
          <div className="mt-1.5 font-mono-code text-2xl font-semibold text-zinc-100">
            {s.file_doc_coverage_pct.toFixed(1)}%
          </div>
          <div className="mt-0.5 text-[11px] text-zinc-500">
            {s.files_with_docstring} / {s.files_total} files
          </div>
        </div>

        <div className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-4">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">File @meta</div>
          <div className="mt-1.5 font-mono-code text-2xl font-semibold text-zinc-100">
            {s.file_meta_coverage_pct.toFixed(1)}%
          </div>
          <div className="mt-0.5 text-[11px] text-zinc-500">
            {s.files_with_meta} / {s.files_total} files
          </div>
        </div>

        <div className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-4">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">Symbol Docstrings</div>
          <div className="mt-1.5 font-mono-code text-2xl font-semibold text-zinc-100">
            {s.symbol_doc_coverage_pct.toFixed(1)}%
          </div>
          <div className="mt-0.5 text-[11px] text-zinc-500">
            {s.symbols_complete + s.symbols_docstring_only} / {s.symbols_total} symbols
          </div>
        </div>

        <div className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-4">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">Symbol @meta</div>
          <div className="mt-1.5 font-mono-code text-2xl font-semibold text-zinc-100">
            {s.symbol_meta_coverage_pct.toFixed(1)}%
          </div>
          <div className="mt-0.5 text-[11px] text-zinc-500">
            {s.symbols_complete + s.symbols_meta_only} / {s.symbols_total} symbols
          </div>
        </div>

        <div className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-4">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">Malformed @meta</div>
          <div
            className={`mt-1.5 font-mono-code text-2xl font-semibold ${
              s.malformed_count > 0 ? 'text-amber-300' : 'text-emerald-400'
            }`}
          >
            {s.malformed_count}
          </div>
          <div className="mt-0.5 text-[11px] text-zinc-500">
            {s.symbols_missing_both} missing both
          </div>
        </div>
      </div>

      {/* Malformed Errors Banner */}
      {report.malformed.length > 0 && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 space-y-2">
          <div className="flex items-center gap-2 text-sm font-medium text-amber-300">
            <AlertTriangle className="h-4 w-4" /> Malformed @meta Annotations ({report.malformed.length})
          </div>
          <div className="space-y-1 font-mono-code text-xs text-amber-100">
            {report.malformed.map((m, i) => (
              <div key={i}>
                {m.file}:{m.line} {m.symbol ? `(${m.symbol})` : ''} — {m.error}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: 'gaps', label: `All Gaps (${filteredFiles.length})` },
            { id: 'missing_both', label: `Missing Both (${s.symbols_missing_both})` },
            { id: 'doc_only', label: `Docstring Only (${s.symbols_docstring_only})` },
            { id: 'meta_only', label: `@meta Only (${s.symbols_meta_only})` },
            { id: 'all', label: `All Files (${s.files_total})` },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id as typeof filter)}
              className={`rounded-md border px-2.5 py-1 text-xs transition ${
                filter === tab.id
                  ? 'border-indigo-500/40 bg-indigo-500/20 text-indigo-200'
                  : 'border-zinc-800 bg-zinc-900/50 text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() =>
            copyPrompt(
              'full',
              `Use ANNOTATE_PROMPT.md to annotate all gaps reported by callmark validator:\n` +
                `- Files missing both docstring & @meta: ${report.files_missing_both.join(', ') || 'none'}\n` +
                `- Files missing @meta only: ${report.files_missing_meta_only.length}\n` +
                `- Symbols missing both: ${s.symbols_missing_both}\n` +
                `- Symbols docstring-only: ${s.symbols_docstring_only}\n` +
                `Run \`python3 scanner/validator.py --config config.json\` after each batch.`,
            )
          }
          className="inline-flex items-center gap-1.5 rounded-md border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
        >
          {copiedId === 'full' ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
          {copiedId === 'full' ? 'Copied!' : 'Copy Batch Prompt'}
        </button>
      </div>

      {/* Per-file Validation Breakdown */}
      <div className="space-y-2">
        {filteredFiles.map((f) => {
          const isOpen = expandedFile === f.path;
          return (
            <div key={f.path} className="rounded-lg border border-zinc-800 bg-zinc-900/40 overflow-hidden">
              <div
                onClick={() => setExpandedFile(isOpen ? null : f.path)}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 cursor-pointer hover:bg-zinc-900/80"
              >
                <div className="min-w-0 flex items-center gap-2">
                  <FileCode2 className="h-4 w-4 shrink-0 text-sky-400" />
                  <span className="font-mono-code text-xs font-medium text-zinc-100 truncate">{f.path}</span>
                  {!f.module_has_docstring && (
                    <span className="rounded border border-rose-500/30 bg-rose-500/10 px-1.5 py-0.5 font-mono-code text-[9px] text-rose-300">
                      no file doc
                    </span>
                  )}
                  {!f.module_has_meta && (
                    <span className="rounded border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 font-mono-code text-[9px] text-amber-300">
                      no file @meta
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-4 text-[11px]">
                  <div className="flex items-center gap-1.5 text-zinc-400">
                    <span>Doc</span>
                    <CoverageBar pct={f.doc_coverage_pct} />
                  </div>
                  <div className="flex items-center gap-1.5 text-zinc-400">
                    <span>@meta</span>
                    <CoverageBar pct={f.meta_coverage_pct} />
                  </div>
                  <span className="font-mono-code text-[10px] text-zinc-500 whitespace-nowrap shrink-0">
                    {f.missing_both} none · {f.docstring_only} doc
                  </span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      copyPrompt(f.path, buildFilePrompt(f));
                    }}
                    className="inline-flex items-center gap-1 rounded border border-indigo-500/30 bg-indigo-500/10 px-2 py-1 text-[11px] text-indigo-300 hover:bg-indigo-500/20"
                  >
                    {copiedId === f.path ? (
                      <Check className="h-3 w-3 text-emerald-400" />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                    Prompt
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenFile(f.path);
                    }}
                    className="rounded border border-zinc-700 bg-zinc-800 px-2 py-1 text-[11px] text-zinc-300 hover:bg-zinc-700"
                  >
                    Open
                  </button>
                </div>
              </div>

              {isOpen && f.issues.length > 0 && (
                <div className="border-t border-zinc-800 bg-zinc-950/60 px-4 py-3 space-y-1.5">
                  {f.issues.map((issue) => (
                    <div
                      key={`${issue.id}-${issue.line}`}
                      className="flex items-center justify-between gap-2 text-xs font-mono-code"
                    >
                      <span className="truncate text-zinc-300">
                        <span className="text-zinc-500 mr-2">L{issue.line}</span>
                        <span className="text-zinc-500 mr-2">{issue.kind}</span>
                        {issue.qualname}
                      </span>
                      <span
                        className={`shrink-0 rounded border px-1.5 py-0.5 text-[10px] ${
                          issue.status === 'missing_both'
                            ? 'border-rose-500/30 bg-rose-500/10 text-rose-300'
                            : issue.status === 'docstring_only'
                              ? 'border-amber-500/30 bg-amber-500/10 text-amber-300'
                              : 'border-sky-500/30 bg-sky-500/10 text-sky-300'
                        }`}
                      >
                        {issue.status === 'missing_both'
                          ? 'missing both'
                          : issue.status === 'docstring_only'
                            ? 'docstring only'
                            : '@meta only'}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}

        {filteredFiles.length === 0 && (
          <div className="rounded-xl border border-zinc-800 bg-zinc-900/30 p-8 text-center text-sm text-zinc-400">
            <ShieldAlert className="mx-auto mb-2 h-6 w-6 text-emerald-400" />
            No files match this gap filter.
          </div>
        )}
      </div>
    </div>
  );
}
