import { useState } from 'react';
import { AlertTriangle, Check, Copy, FileCode2, FileText, ShieldAlert } from 'lucide-react';
import { fetchBundledPrompts } from '../api';
import type { ValidationFileEntry, ValidationReport } from '../types';
import type { ValidationFilter } from '../lib/urlState';

interface RepoContext {
  repoName: string;
  targetPath: string | null;
  profile: string;
  profileLabel: string;
  gitBranch?: string | null;
  gitCommit?: string | null;
  staticMode?: boolean;
}

interface ValidationViewProps extends RepoContext {
  report: ValidationReport;
  filter: ValidationFilter;
  expandedFile: string | null;
  onFilterChange: (f: ValidationFilter) => void;
  onExpandedFileChange: (f: string | null) => void;
  onPreviewFile: (path: string) => void;
}

const META_RULES_INLINE = `Rules (do not change any runtime logic):
- Add/keep a concise top-of-file module docstring with \`@meta\` (priority, role, tags).
- Preserve good existing docstrings — enhance them by adding an \`@meta\` block instead of rewriting prose.
- Allowed \`priority\`: critical | high | normal | low | noise
- Allowed \`role\`: entrypoint | orchestrator | stage | adapter | model | helper | transform | io | telemetry
- Place \`@meta\` inside docstrings (preferred) or as \`# @meta key=value\` comments directly above definitions:
  """Short summary of what this does.

  @meta
  priority: high
  role: stage
  tags: [short, lowercase]
  """`;

function formatContextBlock(ctx: RepoContext): string {
  const lines = [`- Repository: ${ctx.repoName}`];
  if (ctx.targetPath) lines.push(`- Path: ${ctx.targetPath}`);
  lines.push(`- Scan profile: ${ctx.profile}${ctx.profileLabel ? ` (${ctx.profileLabel})` : ''}`);
  if (ctx.gitBranch || ctx.gitCommit) {
    lines.push(`- Git: ${[ctx.gitBranch, ctx.gitCommit].filter(Boolean).join(' @ ')}`);
  }
  return lines.join('\n');
}

function buildFilePrompt(entry: ValidationFileEntry, ctx: RepoContext): string {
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
  const profileFlag = ctx.profile ? ` --profile ${ctx.profile}` : '';
  return `Annotate \`${entry.path}\` in repository **${ctx.repoName}** for CaliprX without changing any runtime logic.

Context:
${formatContextBlock(ctx)}

Missing items reported by validator:
${missingLines.join('\n') || '- All items complete!'}

${META_RULES_INLINE}

Verify from the repository root when finished:
uvx caliprx validate${profileFlag} --file ${entry.path}`;
}

function buildBatchPrompt(
  report: ValidationReport,
  files: ValidationFileEntry[],
  filter: ValidationFilter,
  ctx: RepoContext,
): string {
  const s = report.summary;
  const scopeLabel =
    filter === 'gaps'
      ? 'All Gaps'
      : filter === 'missing_both'
        ? 'Missing Both'
        : filter === 'doc_only'
          ? 'Docstring Only'
          : filter === 'meta_only'
            ? '@meta Only'
            : 'All Files';

  // Group affected files by folder
  const folderMap = new Map<string, { files: number; missingBoth: number; docOnly: number; metaOnly: number }>();
  for (const f of files) {
    const parts = f.path.split('/');
    const folder = parts.length > 1 ? `${parts.slice(0, -1).join('/')}/` : '(root)/';
    const cur = folderMap.get(folder) ?? { files: 0, missingBoth: 0, docOnly: 0, metaOnly: 0 };
    cur.files += 1;
    cur.missingBoth += f.missing_both;
    cur.docOnly += f.docstring_only;
    cur.metaOnly += f.meta_only;
    folderMap.set(folder, cur);
  }
  const topFolders = Array.from(folderMap.entries())
    .sort((a, b) => b[1].files - a[1].files || a[0].localeCompare(b[0]))
    .slice(0, 15)
    .map(([folder, stats]) => {
      const details: string[] = [];
      if (stats.missingBoth > 0) details.push(`${stats.missingBoth} missing both`);
      if (stats.docOnly > 0) details.push(`${stats.docOnly} doc-only`);
      if (stats.metaOnly > 0) details.push(`${stats.metaOnly} @meta-only`);
      return `- ${folder} (${stats.files} file${stats.files === 1 ? '' : 's'}${details.length ? `: ${details.join(', ')}` : ''})`;
    });
  if (folderMap.size > 15) {
    topFolders.push(`- ...and ${folderMap.size - 15} more folder(s)`);
  }

  const fileLines = files.slice(0, 50).map((f) => {
    const notes: string[] = [];
    if (!f.module_has_docstring && !f.module_has_meta) notes.push('no file doc/@meta');
    else if (!f.module_has_docstring) notes.push('no file doc');
    else if (!f.module_has_meta) notes.push('no file @meta');
    if (f.missing_both > 0) notes.push(`${f.missing_both} missing both`);
    if (f.docstring_only > 0) notes.push(`${f.docstring_only} doc-only`);
    if (f.meta_only > 0) notes.push(`${f.meta_only} @meta-only`);
    if (f.malformed.length > 0) notes.push(`${f.malformed.length} malformed`);
    return `- ${f.path}${notes.length ? ` (${notes.join(', ')})` : ''}`;
  });
  if (files.length > 50) {
    fileLines.push(`- ...and ${files.length - 50} more file(s)`);
  }

  const profileFlag = ctx.profile ? ` --profile ${ctx.profile}` : '';
  return `Annotate CaliprX documentation gaps in repository **${ctx.repoName}** in reviewable batches.

Context:
${formatContextBlock(ctx)}
- Active filter: ${scopeLabel} (${files.length} file${files.length === 1 ? '' : 's'})

Summary:
- Files missing both docstring & @meta: ${report.files_missing_both.length}${report.files_missing_both.length > 0 && report.files_missing_both.length <= 10 ? ` (${report.files_missing_both.join(', ')})` : ''}
- Files missing @meta only: ${report.files_missing_meta_only.length}
- Symbols missing both: ${s.symbols_missing_both}
- Symbols docstring-only: ${s.symbols_docstring_only}
- Malformed @meta: ${s.malformed_count}

Affected folders:
${topFolders.join('\n') || '- None'}

Files in this batch (${files.length}):
${fileLines.join('\n') || '- None'}

${META_RULES_INLINE}

Verify after each batch (from the repository root):
uvx caliprx validate${profileFlag}

Optional full guide / ongoing rules (bundled with CaliprX v0.1.8+):
uvx caliprx prompts --write   # saves ANNOTATE_PROMPT.md & AGENT_RULES.md into ./.caliprx/`;
}

function CoverageBar({ pct }: { pct: number }) {
  const color = pct >= 80 ? 'var(--teal)' : pct >= 40 ? 'var(--high)' : 'var(--critical)';
  return (
    <div className="flex items-center gap-2">
      <div className="h-1.5 w-20 overflow-hidden rounded-full" style={{ background: 'var(--surface-sunk)' }}>
        <div className="h-full rounded-full" style={{ width: `${Math.min(100, pct)}%`, background: color }} />
      </div>
      <span className="w-10 text-right font-mono-code text-[11px]" style={{ color: 'var(--text-secondary)' }}>
        {pct.toFixed(0)}%
      </span>
    </div>
  );
}

export function ValidationView({
  report,
  filter,
  expandedFile,
  repoName,
  targetPath,
  profile,
  profileLabel,
  gitBranch,
  gitCommit,
  staticMode = false,
  onFilterChange,
  onExpandedFileChange,
  onPreviewFile,
}: ValidationViewProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const s = report.summary;
  const ctx: RepoContext = { repoName, targetPath, profile, profileLabel, gitBranch, gitCommit, staticMode };

  async function copyBundledDoc(id: string, field: 'annotate_prompt' | 'agent_rules') {
    try {
      const prompts = await fetchBundledPrompts();
      const text = prompts[field];
      if (!text) return;
      await copyPrompt(id, text);
    } catch {
      // ignore
    }
  }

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
      // ignore
    }
  }

  return (
    <div className="h-full overflow-y-auto p-6 space-y-6" style={{ background: 'var(--bg)' }}>
      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        {[
          { label: 'File Docstrings', value: `${s.file_doc_coverage_pct.toFixed(1)}%`, sub: `${s.files_with_docstring} / ${s.files_total} files` },
          { label: 'File @meta', value: `${s.file_meta_coverage_pct.toFixed(1)}%`, sub: `${s.files_with_meta} / ${s.files_total} files` },
          { label: 'Symbol Docstrings', value: `${s.symbol_doc_coverage_pct.toFixed(1)}%`, sub: `${s.symbols_complete + s.symbols_docstring_only} / ${s.symbols_total} symbols` },
          { label: 'Symbol @meta', value: `${s.symbol_meta_coverage_pct.toFixed(1)}%`, sub: `${s.symbols_complete + s.symbols_meta_only} / ${s.symbols_total} symbols` },
          {
            label: 'Malformed @meta',
            value: String(s.malformed_count),
            sub: `${s.symbols_missing_both} missing both`,
            accent: s.malformed_count > 0 ? 'var(--high)' : 'var(--teal)',
          },
        ].map((kpi) => (
          <div key={kpi.label} className="cm-card rounded-xl p-4">
            <div className="text-[10px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
              {kpi.label}
            </div>
            <div
              className="mt-1.5 font-mono-code text-2xl font-semibold"
              style={{ color: kpi.accent || 'var(--text)' }}
            >
              {kpi.value}
            </div>
            <div className="mt-0.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
              {kpi.sub}
            </div>
          </div>
        ))}
      </div>

      {report.malformed.length > 0 && (
        <div
          className="rounded-xl p-4 space-y-2"
          style={{ background: 'var(--high-soft)', border: '1px solid var(--high-border)' }}
        >
          <div className="flex items-center gap-2 text-sm font-medium" style={{ color: 'var(--high)' }}>
            <AlertTriangle className="h-4 w-4" /> Malformed @meta Annotations ({report.malformed.length})
          </div>
          <div className="space-y-1 font-mono-code text-xs" style={{ color: 'var(--text)' }}>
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
          {([
            { id: 'gaps', label: `All Gaps (${filteredFiles.length})` },
            { id: 'missing_both', label: `Missing Both (${s.symbols_missing_both})` },
            { id: 'doc_only', label: `Docstring Only (${s.symbols_docstring_only})` },
            { id: 'meta_only', label: `@meta Only (${s.symbols_meta_only})` },
            { id: 'all', label: `All Files (${s.files_total})` },
          ] as const).map((tab) => {
            const active = filter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onFilterChange(tab.id)}
                style={
                  active
                    ? { background: 'var(--accent-soft)', borderColor: 'var(--accent-border)', color: 'var(--accent)' }
                    : { background: 'var(--surface)', borderColor: 'var(--border)', color: 'var(--text-secondary)' }
                }
                className="rounded-md border px-2.5 py-1 text-xs font-medium transition hover:border-[var(--border-strong)]"
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {!staticMode && (
            <>
              <button
                type="button"
                onClick={() => copyBundledDoc('annotate-md', 'annotate_prompt')}
                className="cm-btn inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium"
                title="Copy full bundled ANNOTATE_PROMPT.md"
              >
                {copiedId === 'annotate-md' ? (
                  <Check className="h-3.5 w-3.5" style={{ color: 'var(--teal)' }} />
                ) : (
                  <FileText className="h-3.5 w-3.5" />
                )}
                {copiedId === 'annotate-md' ? 'Copied!' : 'ANNOTATE_PROMPT'}
              </button>
              <button
                type="button"
                onClick={() => copyBundledDoc('rules-md', 'agent_rules')}
                className="cm-btn inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium"
                title="Copy full bundled AGENT_RULES.md for AGENTS.md / CLAUDE.md"
              >
                {copiedId === 'rules-md' ? (
                  <Check className="h-3.5 w-3.5" style={{ color: 'var(--teal)' }} />
                ) : (
                  <FileText className="h-3.5 w-3.5" />
                )}
                {copiedId === 'rules-md' ? 'Copied!' : 'AGENT_RULES'}
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() =>
              copyPrompt('full', buildBatchPrompt(report, filteredFiles, filter, ctx))
            }
            className="cm-btn-accent inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium"
          >
            {copiedId === 'full' ? (
              <Check className="h-3.5 w-3.5" />
            ) : (
              <Copy className="h-3.5 w-3.5" />
            )}
            {copiedId === 'full' ? 'Copied!' : 'Copy Batch Prompt'}
          </button>
        </div>
      </div>

      {/* File Rows */}
      <div className="space-y-2">
        {filteredFiles.map((f) => {
          const isOpen = expandedFile === f.path;
          return (
            <div key={f.path} className="cm-card rounded-xl overflow-hidden">
              <div
                onClick={() => onExpandedFileChange(isOpen ? null : f.path)}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 cursor-pointer transition hover:bg-[var(--surface-hover)]"
              >
                <div className="min-w-0 flex items-center gap-2">
                  <FileCode2 className="h-4 w-4 shrink-0" style={{ color: 'var(--accent)' }} />
                  <span className="font-mono-code text-xs font-semibold truncate" style={{ color: 'var(--text)' }}>
                    {f.path}
                  </span>
                  {!f.module_has_docstring && (
                    <span
                      className="rounded border px-1.5 py-0.5 font-mono-code text-[9px] whitespace-nowrap"
                      style={{ background: 'var(--critical-soft)', borderColor: 'var(--critical-border)', color: 'var(--critical)' }}
                    >
                      no file doc
                    </span>
                  )}
                  {!f.module_has_meta && (
                    <span
                      className="rounded border px-1.5 py-0.5 font-mono-code text-[9px] whitespace-nowrap"
                      style={{ background: 'var(--high-soft)', borderColor: 'var(--high-border)', color: 'var(--high)' }}
                    >
                      no file @meta
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-4 text-[11px]">
                  <div className="flex items-center gap-1.5" style={{ color: 'var(--text-muted)' }}>
                    <span>Doc</span>
                    <CoverageBar pct={f.doc_coverage_pct} />
                  </div>
                  <div className="flex items-center gap-1.5" style={{ color: 'var(--text-muted)' }}>
                    <span>@meta</span>
                    <CoverageBar pct={f.meta_coverage_pct} />
                  </div>
                  <span
                    className="font-mono-code text-[10px] whitespace-nowrap shrink-0"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {f.missing_both} none · {f.docstring_only} doc
                  </span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      copyPrompt(f.path, buildFilePrompt(f, ctx));
                    }}
                    className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium"
                    style={{ background: 'var(--accent-soft)', border: '1px solid var(--accent-border)', color: 'var(--accent)' }}
                  >
                    {copiedId === f.path ? <Check className="h-3 w-3" style={{ color: 'var(--teal)' }} /> : <Copy className="h-3 w-3" />}
                    Prompt
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onPreviewFile(f.path);
                    }}
                    className="cm-btn rounded-md px-2 py-1 text-[11px]"
                  >
                    Preview
                  </button>
                </div>
              </div>

              {isOpen && f.issues.length > 0 && (
                <div
                  className="px-4 py-3 space-y-1.5"
                  style={{ borderTop: '1px solid var(--border)', background: 'var(--surface-sunk)' }}
                >
                  {f.issues.map((issue) => (
                    <div
                      key={`${issue.id}-${issue.line}`}
                      className="flex items-center justify-between gap-2 text-xs font-mono-code"
                    >
                      <span className="truncate" style={{ color: 'var(--text)' }}>
                        <span className="mr-2" style={{ color: 'var(--text-muted)' }}>L{issue.line}</span>
                        <span className="mr-2" style={{ color: 'var(--text-muted)' }}>{issue.kind}</span>
                        {issue.qualname}
                      </span>
                      <span
                        className="shrink-0 rounded border px-1.5 py-0.5 text-[10px]"
                        style={
                          issue.status === 'missing_both'
                            ? { background: 'var(--critical-soft)', borderColor: 'var(--critical-border)', color: 'var(--critical)' }
                            : issue.status === 'docstring_only'
                              ? { background: 'var(--high-soft)', borderColor: 'var(--high-border)', color: 'var(--high)' }
                              : { background: 'var(--sky-soft)', borderColor: 'var(--sky-border)', color: 'var(--sky)' }
                        }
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
          <div className="cm-card rounded-xl p-8 text-center text-sm" style={{ color: 'var(--text-secondary)' }}>
            <ShieldAlert className="mx-auto mb-2 h-6 w-6" style={{ color: 'var(--teal)' }} />
            No files match this gap filter.
          </div>
        )}
      </div>
    </div>
  );
}
