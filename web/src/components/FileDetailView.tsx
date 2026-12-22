import { AlertTriangle, ArrowRight, Code2, FileCode2, Folder, GitBranch, Zap } from 'lucide-react';
import type { FileRecord, FileTreeNode, GraphData, SymbolRecord } from '../types';
import type { AdjacencyIndex } from '../lib/filterGraph';
import { LayerBadge, PriorityBadge, RoleBadge } from './badges';
import { MetaInfoPopover } from './MetaInfoPopover';

interface FileDetailViewProps {
  selectedFile: FileRecord | null;
  selectedFolder: FileTreeNode | null;
  graph: GraphData;
  adj: AdjacencyIndex;
  onSelectFile: (path: string) => void;
  onOpenCallTree: (symbolId: string) => void;
}

export function FileDetailView({
  selectedFile,
  selectedFolder,
  graph,
  adj,
  onSelectFile,
  onOpenCallTree,
}: FileDetailViewProps) {
  if (selectedFolder && !selectedFile) {
    const children = selectedFolder.children ?? [];
    return (
      <div className="h-full overflow-y-auto p-6 space-y-6">
        <div className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-5">
          <div className="flex items-center gap-2.5">
            <Folder className="h-5 w-5 text-indigo-400" />
            <h2 className="font-mono-code text-lg font-semibold text-zinc-100">
              {selectedFolder.path || '/'}
            </h2>
          </div>
          <p className="mt-3 text-sm leading-relaxed text-zinc-300">
            {selectedFolder.description || (
              <span className="italic text-zinc-500">
                No folder summary yet. Add a docstring to <code>{selectedFolder.path}/__init__.py</code> or define a description in <code>config.json</code>.
              </span>
            )}
          </p>
          <div className="mt-4 flex flex-wrap gap-3 text-xs text-zinc-400 font-mono-code">
            <span>{selectedFolder.file_count} files</span>
            <span>·</span>
            <span>{selectedFolder.symbols_count} symbols</span>
            <span>·</span>
            <span>{selectedFolder.lines.toLocaleString()} lines</span>
            {selectedFolder.description_source && selectedFolder.description_source !== 'none' && (
              <>
                <span>·</span>
                <span className="text-emerald-400/80">summary from {selectedFolder.description_source}</span>
              </>
            )}
          </div>
        </div>

        <div className="space-y-2">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-500">Contents</h3>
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
                  className="flex items-start justify-between gap-4 rounded-lg border border-zinc-800 bg-zinc-900/40 p-3 text-left transition hover:border-zinc-700 hover:bg-zinc-900/80"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      {child.type === 'folder' ? (
                        <Folder className="h-4 w-4 shrink-0 text-indigo-400" />
                      ) : (
                        <FileCode2 className="h-4 w-4 shrink-0 text-sky-400" />
                      )}
                      <span className="font-mono-code text-xs font-medium text-zinc-200 truncate">
                        {child.name}
                      </span>
                      {child.layer && <LayerBadge layer={child.layer} />}
                    </div>
                    <p className="mt-1 line-clamp-2 text-xs text-zinc-400">
                      {fileRec?.docstring || child.description || 'No description yet.'}
                    </p>
                  </div>
                  <div className="shrink-0 text-right font-mono-code text-[10px] text-zinc-500">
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
      <div className="flex h-full items-center justify-center p-8 text-center">
        <div className="max-w-sm space-y-2">
          <Code2 className="mx-auto h-8 w-8 text-zinc-700" />
          <p className="text-sm font-medium text-zinc-300">Select a file or folder from the left explorer</p>
          <p className="text-xs text-zinc-500">
            Inspect module purpose, exports, class/function definitions, metadata provenance, and jump directly into the recursive call tree.
          </p>
        </div>
      </div>
    );
  }

  const symbols: SymbolRecord[] = selectedFile.symbols
    .map((id) => graph.symbols[id])
    .filter((s): s is SymbolRecord => Boolean(s));

  return (
    <div className="h-full overflow-y-auto p-6 space-y-6">
      {/* File Header Card */}
      <div className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-5">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <FileCode2 className="h-5 w-5 shrink-0 text-sky-400" />
              <h2 className="font-mono-code text-base font-semibold text-zinc-100 break-all">
                {selectedFile.path}
              </h2>
            </div>
            <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
              <PriorityBadge level={selectedFile.meta.priority.value} />
              <RoleBadge role={selectedFile.meta.role.value} />
              <LayerBadge layer={selectedFile.meta.layer.value} />
              {selectedFile.meta.tags.value.map((t) => (
                <span
                  key={t}
                  className="rounded bg-zinc-800 px-1.5 py-0.5 font-mono-code text-[10px] text-zinc-400"
                >
                  #{t}
                </span>
              ))}
              <span className="ml-1 font-mono-code text-[10px] text-zinc-500">
                {selectedFile.lines} lines · {symbols.length} symbols
              </span>
            </div>
          </div>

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

        <div className="mt-4 rounded-lg border border-zinc-800/80 bg-zinc-950/60 p-3.5">
          {selectedFile.docstring ? (
            <p className="whitespace-pre-line text-sm leading-relaxed text-zinc-200">
              {selectedFile.docstring}
            </p>
          ) : (
            <p className="text-xs italic text-rose-300/80">
              Missing module docstring. Run the Validation tab prompt to annotate this file.
            </p>
          )}
        </div>

        {selectedFile.parse_error && (
          <div className="mt-3 flex items-center gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 p-2.5 text-xs text-rose-200">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>{selectedFile.parse_error}</span>
          </div>
        )}

        {selectedFile.exports.length > 0 && (
          <div className="mt-4">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500 mb-1.5">
              Top-Level Exports
            </div>
            <div className="flex flex-wrap gap-1.5">
              {selectedFile.exports.map((ex) => (
                <span
                  key={ex}
                  className="rounded border border-zinc-800 bg-zinc-950/70 px-2 py-0.5 font-mono-code text-[11px] text-zinc-300"
                >
                  {ex}
                </span>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Definitions List */}
      <div className="space-y-2.5">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
          Classes, Functions &amp; Methods ({symbols.length})
        </h3>
        {symbols.length === 0 ? (
          <div className="rounded-lg border border-zinc-800 bg-zinc-900/30 p-4 text-xs text-zinc-500">
            No classes or functions defined in this file (likely re-exports or constants).
          </div>
        ) : (
          <div className="space-y-2">
            {symbols.map((sym) => {
              const outCount = (adj.outgoing.get(sym.id) ?? []).length;
              const inCount = (adj.incoming.get(sym.id) ?? []).length;
              const isIndented = sym.parent_class !== null;
              return (
                <div
                  key={sym.id}
                  className={`rounded-lg border border-zinc-800 bg-zinc-900/40 p-3.5 transition hover:border-zinc-700 ${
                    isIndented ? 'ml-5 border-l-2 border-l-indigo-500/40' : ''
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {sym.is_entrypoint && (
                          <span className="inline-flex items-center gap-1 rounded border border-rose-500/40 bg-rose-500/15 px-1.5 py-0.5 font-mono-code text-[10px] text-rose-200">
                            <Zap className="h-2.5 w-2.5" />
                            {sym.entrypoint_label}
                          </span>
                        )}
                        <span className="font-mono-code text-xs font-semibold text-zinc-100">
                          {sym.qualname}
                        </span>
                        <span className="font-mono-code text-[10px] text-zinc-500">
                          {sym.kind} · L{sym.line}-{sym.end_line}
                        </span>
                      </div>
                      <div className="mt-1 font-mono-code text-[11px] text-zinc-400 break-words">
                        {sym.signature}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <PriorityBadge level={sym.meta.priority.value} compact />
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

                  <p className="mt-2 whitespace-pre-line text-xs leading-relaxed text-zinc-300">
                    {sym.docstring || (
                      <span className="italic text-zinc-500">Missing docstring.</span>
                    )}
                  </p>

                  <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-zinc-800/60">
                    <div className="flex flex-wrap items-center gap-2 text-[10px] font-mono-code text-zinc-500">
                      <span>callers: {inCount}</span>
                      <span>·</span>
                      <span>calls: {outCount}</span>
                      {sym.meta.tags.value.map((t) => (
                        <span key={t} className="text-zinc-400">
                          #{t}
                        </span>
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={() => onOpenCallTree(sym.id)}
                      className="inline-flex items-center gap-1 rounded border border-indigo-500/30 bg-indigo-500/10 px-2 py-0.5 text-[11px] font-medium text-indigo-300 transition hover:bg-indigo-500/20"
                    >
                      <GitBranch className="h-3 w-3" />
                      Trace calls
                      <ArrowRight className="h-3 w-3" />
                    </button>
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
