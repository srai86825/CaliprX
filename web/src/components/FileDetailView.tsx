import { AlertTriangle, ArrowRight, Code2, ExternalLink, FileCode2, Folder, GitBranch, Zap } from 'lucide-react';
import type { FileRecord, FileTreeNode, GraphData, SymbolRecord } from '../types';
import type { AdjacencyIndex } from '../lib/filterGraph';
import { parseSignature } from '../lib/parseSignature';
import { LayerBadge, PriorityBadge, priorityAccentColor, RoleBadge, TagPill } from './badges';
import { MetaInfoPopover } from './MetaInfoPopover';

interface FileDetailViewProps {
  selectedFile: FileRecord | null;
  selectedFolder: FileTreeNode | null;
  graph: GraphData;
  adj: AdjacencyIndex;
  onSelectFile: (path: string) => void;
  onOpenCallTree: (symbolId: string) => void;
  onOpenDefinition: (symbolId: string) => void;
  buildFileUrl: (path: string) => string;
}

export function FileDetailView({
  selectedFile,
  selectedFolder,
  graph,
  adj,
  onSelectFile,
  onOpenCallTree,
  onOpenDefinition,
  buildFileUrl,
}: FileDetailViewProps) {
  if (selectedFolder && !selectedFile) {
    const children = selectedFolder.children ?? [];
    return (
      <div className="h-full overflow-y-auto p-6 space-y-6" style={{ background: 'var(--bg)' }}>
        <div className="cm-card rounded-xl p-5">
          <div className="flex items-center gap-2.5">
            <Folder className="h-5 w-5" style={{ color: 'var(--accent)' }} />
            <h2 className="font-mono-code text-lg font-semibold" style={{ color: 'var(--text)' }}>
              {selectedFolder.path || '/'}
            </h2>
          </div>
          <p className="mt-3 text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
            {selectedFolder.description || (
              <span className="italic" style={{ color: 'var(--text-muted)' }}>
                No folder summary yet. Add a docstring to <code>{selectedFolder.path}/__init__.py</code> or define it in <code>config.json</code>.
              </span>
            )}
          </p>
          <div className="mt-4 flex flex-wrap gap-3 text-xs font-mono-code" style={{ color: 'var(--text-muted)' }}>
            <span>{selectedFolder.file_count} files</span>
            <span>·</span>
            <span>{selectedFolder.symbols_count} symbols</span>
            <span>·</span>
            <span>{selectedFolder.lines.toLocaleString()} lines</span>
            {selectedFolder.description_source && selectedFolder.description_source !== 'none' && (
              <>
                <span>·</span>
                <span style={{ color: 'var(--teal)' }}>summary from {selectedFolder.description_source}</span>
              </>
            )}
          </div>
        </div>

        <div className="space-y-2">
          <h3 className="text-[10px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
            Contents
          </h3>
          <div className="grid grid-cols-1 gap-2">
            {children.map((child) => {
              const fileRec = child.type === 'file' ? graph.files[child.path] : null;
              return (
                <button
                  key={child.path}
                  type="button"
                  onClick={() => {
                    if (child.type === 'file') onSelectFile(child.path);
                  }}
                  className="cm-card flex items-start justify-between gap-4 rounded-xl p-3.5 text-left transition hover:border-[var(--border-strong)]"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      {child.type === 'folder' ? (
                        <Folder className="h-4 w-4 shrink-0" style={{ color: 'var(--accent)' }} />
                      ) : (
                        <FileCode2 className="h-4 w-4 shrink-0" style={{ color: 'var(--sky)' }} />
                      )}
                      <span className="font-mono-code text-xs font-semibold truncate" style={{ color: 'var(--text)' }}>
                        {child.name}
                      </span>
                      {child.layer && <LayerBadge layer={child.layer} />}
                    </div>
                    <p className="mt-1 line-clamp-2 text-xs" style={{ color: 'var(--text-secondary)' }}>
                      {fileRec?.docstring || child.description || 'No description yet.'}
                    </p>
                  </div>
                  <div className="shrink-0 text-right font-mono-code text-[10px]" style={{ color: 'var(--text-muted)' }}>
                    <div>{child.lines} lines</div>
                    <div>{child.symbols_count} syms</div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  if (!selectedFile) {
    return (
      <div className="flex h-full items-center justify-center p-8 text-center" style={{ background: 'var(--bg)' }}>
        <div className="max-w-sm space-y-2">
          <Code2 className="mx-auto h-8 w-8" style={{ color: 'var(--border-strong)' }} />
          <p className="text-sm font-medium" style={{ color: 'var(--text)' }}>
            Select a file or folder from the left explorer
          </p>
          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
            Inspect module purpose, exports, definitions, source code, and jump into the N-ary call tree.
          </p>
        </div>
      </div>
    );
  }

  const symbols: SymbolRecord[] = selectedFile.symbols
    .map((id) => graph.symbols[id])
    .filter((s): s is SymbolRecord => Boolean(s));

  return (
    <div className="h-full overflow-y-auto p-6 space-y-6" style={{ background: 'var(--bg)' }}>
      {/* File Header Card */}
      <div className="cm-card rounded-xl p-5">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <FileCode2 className="h-5 w-5 shrink-0" style={{ color: 'var(--accent)' }} />
              <h2 className="font-mono-code text-base font-semibold break-words" style={{ color: 'var(--text)' }}>
                {selectedFile.path}
              </h2>
            </div>
            <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
              <PriorityBadge level={selectedFile.meta.priority.value} />
              <RoleBadge role={selectedFile.meta.role.value} />
              <LayerBadge layer={selectedFile.meta.layer.value} />
              {selectedFile.meta.tags.value.map((t) => (
                <TagPill key={t} tag={t} />
              ))}
              <span className="ml-1 font-mono-code text-[10px]" style={{ color: 'var(--text-muted)' }}>
                {selectedFile.lines} lines · {symbols.length} symbols
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <a
              href={buildFileUrl(selectedFile.path)}
              target="_blank"
              rel="noopener noreferrer"
              className="cm-btn inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px]"
              title="Open file detail in new tab"
            >
              <ExternalLink className="h-3 w-3" /> New tab
            </a>
            <MetaInfoPopover
              title={selectedFile.path}
              subtitle="Module metadata"
              meta={selectedFile.meta}
              hasDocstring={selectedFile.has_docstring}
              hasMeta={selectedFile.has_meta}
              metaLocation={selectedFile.meta_location}
              metaErrors={selectedFile.meta_errors}
              linesLabel={`${selectedFile.lines} lines`}
            />
          </div>
        </div>

        <div
          className="mt-4 rounded-lg p-3.5"
          style={{ background: 'var(--surface-sunk)', border: '1px solid var(--border)' }}
        >
          {selectedFile.docstring ? (
            <p className="whitespace-pre-line text-sm leading-relaxed" style={{ color: 'var(--text)' }}>
              {selectedFile.docstring}
            </p>
          ) : (
            <p className="text-xs italic" style={{ color: 'var(--critical)' }}>
              Missing module docstring. Run the Validation tab prompt to annotate this file.
            </p>
          )}
        </div>

        {selectedFile.parse_error && (
          <div
            className="mt-3 flex items-center gap-2 rounded-lg p-2.5 text-xs"
            style={{ background: 'var(--critical-soft)', border: '1px solid var(--critical-border)', color: 'var(--critical)' }}
          >
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>{selectedFile.parse_error}</span>
          </div>
        )}

        {selectedFile.exports.length > 0 && (
          <div className="mt-4">
            <div className="text-[10px] font-semibold uppercase tracking-wider mb-1.5" style={{ color: 'var(--text-muted)' }}>
              Top-Level Exports
            </div>
            <div className="flex flex-wrap gap-1.5">
              {selectedFile.exports.map((ex) => (
                <span
                  key={ex}
                  className="rounded px-2 py-0.5 font-mono-code text-[11px]"
                  style={{ background: 'var(--surface-sunk)', border: '1px solid var(--border)', color: 'var(--text-secondary)' }}
                >
                  {ex}
                </span>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Definitions */}
      <div className="space-y-2.5">
        <h3 className="text-[10px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
          Classes, Functions &amp; Methods ({symbols.length})
        </h3>
        {symbols.length === 0 ? (
          <div className="cm-card rounded-xl p-4 text-xs" style={{ color: 'var(--text-muted)' }}>
            No classes or functions defined in this file.
          </div>
        ) : (
          <div className="space-y-2">
            {symbols.map((sym) => {
              const outCount = (adj.outgoing.get(sym.id) ?? []).length;
              const inCount = (adj.incoming.get(sym.id) ?? []).length;
              const parsed = parseSignature(sym.signature);
              return (
                <div
                  key={sym.id}
                  style={{
                    borderLeft: `3px solid ${priorityAccentColor(sym.meta.priority.value)}`,
                  }}
                  className={`cm-card rounded-xl p-3.5 ${sym.parent_class ? 'ml-6' : ''}`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {sym.is_entrypoint && (
                          <span
                            className="inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono-code text-[10px]"
                            style={{ background: 'var(--critical-soft)', borderColor: 'var(--critical-border)', color: 'var(--critical)' }}
                          >
                            <Zap className="h-2.5 w-2.5" />
                            {sym.entrypoint_label}
                          </span>
                        )}
                        <span className="font-mono-code text-xs font-semibold" style={{ color: 'var(--text)' }}>
                          {sym.qualname}
                        </span>
                        <span className="font-mono-code text-[10px]" style={{ color: 'var(--text-muted)' }}>
                          {sym.kind} · L{sym.line}-{sym.end_line}
                        </span>
                      </div>
                      <div className="mt-1 font-mono-code text-[11px] break-words" style={{ color: 'var(--text-secondary)' }}>
                        <span>{parsed.paramsCompact}</span>
                        {parsed.returnType && <span style={{ color: 'var(--teal)' }}> → {parsed.returnType}</span>}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <PriorityBadge level={sym.meta.priority.value} />
                      <RoleBadge role={sym.meta.role.value} />
                      <MetaInfoPopover
                        title={sym.qualname}
                        subtitle={sym.file_path}
                        meta={sym.meta}
                        hasDocstring={sym.has_docstring}
                        hasMeta={sym.has_meta}
                        metaLocation={sym.meta_location}
                        metaErrors={sym.meta_errors}
                        signature={sym.signature}
                        linesLabel={`L${sym.line}-${sym.end_line}`}
                      />
                    </div>
                  </div>

                  <p className="mt-2 whitespace-pre-line text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                    {sym.docstring || <span className="italic" style={{ color: 'var(--text-muted)' }}>Missing docstring.</span>}
                  </p>

                  <div
                    className="mt-2.5 flex flex-wrap items-center justify-between gap-2 pt-2"
                    style={{ borderTop: '1px solid var(--border)' }}
                  >
                    <div className="flex flex-wrap items-center gap-2 text-[10px] font-mono-code" style={{ color: 'var(--text-muted)' }}>
                      <span>callers: {inCount}</span>
                      <span>·</span>
                      <span>calls: {outCount}</span>
                      {sym.meta.tags.value.map((t) => (
                        <TagPill key={t} tag={t} />
                      ))}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onOpenDefinition(sym.id)}
                        className="cm-btn inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium"
                      >
                        <Code2 className="h-3 w-3" /> Source
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenCallTree(sym.id)}
                        className="inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-medium transition"
                        style={{
                          background: 'var(--accent-soft)',
                          border: '1px solid var(--accent-border)',
                          color: 'var(--accent)',
                        }}
                      >
                        <GitBranch className="h-3 w-3" /> Trace <ArrowRight className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
