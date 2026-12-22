import { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Crosshair,
  ExternalLink,
  FileCode2,
  GitBranch,
  RotateCcw,
  Search,
  Zap,
} from 'lucide-react';
import type { CallEdge, EntryPoint, GraphData, PriorityLevel } from '../types';
import {
  computeDescendantMatchCounts,
  countUniqueEdges,
  isQueryRelaxed,
  matchesQuery,
  type AdjacencyIndex,
  type CallTreeQuery,
} from '../lib/filterGraph';
import { LayerBadge, PriorityBadge, RoleBadge } from './badges';
import { MetaInfoPopover } from './MetaInfoPopover';

interface CallTreeExplorerProps {
  graph: GraphData;
  adj: AdjacencyIndex;
  entrypoints: EntryPoint[];
  rootId: string | null;
  onSelectRoot: (id: string) => void;
  onOpenFile: (path: string) => void;
}

const DEFAULT_QUERY: CallTreeQuery = {
  minPriority: 'noise',
  search: '',
  role: 'all',
  layer: 'all',
  tag: '',
  showExternal: false,
  maxDepth: 10,
};

export function CallTreeExplorer({
  graph,
  adj,
  entrypoints,
  rootId,
  onSelectRoot,
  onOpenFile,
}: CallTreeExplorerProps) {
  const [query, setQuery] = useState<CallTreeQuery>(DEFAULT_QUERY);
  const [rootSearch, setRootSearch] = useState('');
  const [expandedNodes, setExpandedNodes] = useState<Set<string>>(() =>
    rootId ? new Set([`0:${rootId}`]) : new Set(),
  );
  const [showSkippedFor, setShowSkippedFor] = useState<Set<string>>(new Set());

  const allLayers = useMemo(() => {
    const s = new Set<string>();
    Object.values(graph.symbols).forEach((sym) => s.add(sym.meta.layer.value));
    return Array.from(s).sort();
  }, [graph]);

  const allRoles = useMemo(() => {
    const s = new Set<string>();
    Object.values(graph.symbols).forEach((sym) => s.add(sym.meta.role.value));
    return Array.from(s).sort();
  }, [graph]);

  const activeRoot = rootId && graph.symbols[rootId] ? rootId : entrypoints[0]?.id ?? Object.keys(graph.symbols)[0] ?? null;

  const descendantMatchCounts = useMemo(() => {
    if (!activeRoot) return new Map<string, number>();
    return computeDescendantMatchCounts(activeRoot, graph, adj, query);
  }, [activeRoot, graph, adj, query]);

  const matchingRootOptions = useMemo(() => {
    const q = rootSearch.trim().toLowerCase();
    if (!q) return [];
    return Object.values(graph.symbols)
      .filter((s) => s.qualname.toLowerCase().includes(q) || s.file_path.toLowerCase().includes(q))
      .slice(0, 30);
  }, [graph, rootSearch]);

  const relaxed = isQueryRelaxed(query);

  function toggleExpand(pathKey: string) {
    setExpandedNodes((prev) => {
      const next = new Set(prev);
      if (next.has(pathKey)) next.delete(pathKey);
      else next.add(pathKey);
      return next;
    });
  }

  function expandToDepth(targetDepth: number) {
    if (!activeRoot) return;
    const next = new Set<string>();
    function walk(symId: string, depth: number, pathKey: string, ancestors: Set<string>) {
      if (depth >= targetDepth) return;
      next.add(pathKey);
      const out = countUniqueEdges(adj.outgoing.get(symId) ?? [], query.showExternal);
      for (const edge of out) {
        if (edge.to.startsWith('ext::') || ancestors.has(edge.to)) continue;
        const sym = graph.symbols[edge.to];
        if (!sym) continue;
        const shouldShow = relaxed || matchesQuery(sym, query) || (descendantMatchCounts.get(edge.to) ?? 0) > 0;
        if (!shouldShow) continue;
        const childAnc = new Set(ancestors);
        childAnc.add(edge.to);
        walk(edge.to, depth + 1, `${pathKey}>${edge.to}`, childAnc);
      }
    }
    walk(activeRoot, 0, activeRoot, new Set([activeRoot]));
    setExpandedNodes(next);
  }

  function renderEdgeContext(edge: CallEdge) {
    return (
      <span className="inline-flex items-center gap-1 font-mono-code text-[9px] text-zinc-500">
        <span>:{edge.line}</span>
        {edge.awaited && <span className="rounded bg-cyan-500/10 px-1 text-cyan-300">await</span>}
        {edge.in_loop && <span className="rounded bg-amber-500/10 px-1 text-amber-300">loop</span>}
        {edge.in_try && <span className="rounded bg-purple-500/10 px-1 text-purple-300">try</span>}
        {edge.in_branch && <span className="rounded bg-zinc-700/60 px-1 text-zinc-300">if</span>}
      </span>
    );
  }

  function renderNode(
    symId: string,
    depth: number,
    pathKey: string,
    ancestors: Set<string>,
    incomingEdge: CallEdge | null,
  ) {
    // External boundary node
    if (symId.startsWith('ext::')) {
      const ext = graph.external_nodes[symId];
      return (
        <div
          key={pathKey}
          style={{ marginLeft: `${depth * 20}px` }}
          className="my-0.5 flex items-center gap-2 rounded border border-dashed border-zinc-800 bg-zinc-950/50 px-2.5 py-1 text-xs text-zinc-500"
        >
          <ExternalLink className="h-3 w-3 shrink-0" />
          <span className="font-mono-code truncate">{ext?.name ?? symId.slice(5)}</span>
          <span className="rounded bg-zinc-800 px-1.5 py-0.5 font-mono-code text-[9px] uppercase">external</span>
          {incomingEdge && <span className="ml-auto">{renderEdgeContext(incomingEdge)}</span>}
        </div>
      );
    }

    const sym = graph.symbols[symId];
    if (!sym) return null;

    const isCycle = incomingEdge !== null && ancestors.has(symId);
    const directMatch = relaxed || matchesQuery(sym, query);
    const deepMatches = descendantMatchCounts.get(symId) ?? 0;
    const isPassThrough = !directMatch && deepMatches > 0;

    const rawOut = countUniqueEdges(adj.outgoing.get(symId) ?? [], query.showExternal);
    const revealSkipped = showSkippedFor.has(pathKey);

    const visibleChildren: CallEdge[] = [];
    let skippedCount = 0;
    for (const edge of rawOut) {
      if (edge.to.startsWith('ext::')) {
        if (query.showExternal) visibleChildren.push(edge);
        continue;
      }
      const childSym = graph.symbols[edge.to];
      if (!childSym) continue;
      if (relaxed || revealSkipped || matchesQuery(childSym, query) || (descendantMatchCounts.get(edge.to) ?? 0) > 0) {
        visibleChildren.push(edge);
      } else {
        skippedCount += 1;
      }
    }

    const canExpand = !isCycle && depth < query.maxDepth && (visibleChildren.length > 0 || skippedCount > 0);
    const defaultOpen = depth === 0 || (depth <= 1 && !sym.meta.skip_children.value);
    const isExpanded = expandedNodes.has(pathKey) || (!expandedNodes.size && defaultOpen);

    return (
      <div key={pathKey} className="my-1">
        <div
          style={{ marginLeft: `${depth * 20}px` }}
          className={`group flex items-start justify-between gap-2 rounded-lg border px-2.5 py-2 transition ${
            depth === 0
              ? 'border-indigo-500/40 bg-indigo-500/10'
              : isPassThrough
                ? 'border-zinc-800/80 bg-zinc-900/25 opacity-70 hover:opacity-100'
                : 'border-zinc-800 bg-zinc-900/50 hover:border-zinc-700'
          }`}
        >
          <div className="min-w-0 flex items-start gap-1.5">
            {canExpand ? (
              <button
                type="button"
                onClick={() => toggleExpand(pathKey)}
                className="mt-0.5 rounded p-0.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
              >
                {isExpanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
              </button>
            ) : (
              <span className="mt-1 inline-block h-3.5 w-4 shrink-0 text-center text-[10px] text-zinc-700">•</span>
            )}

            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                {sym.is_entrypoint && (
                  <span className="inline-flex items-center gap-0.5 rounded border border-rose-500/40 bg-rose-500/15 px-1.5 py-0.5 font-mono-code text-[9px] text-rose-200">
                    <Zap className="h-2.5 w-2.5" />
                    {sym.entrypoint_label}
                  </span>
                )}
                <span className={`font-mono-code text-xs font-medium ${isPassThrough ? 'text-zinc-400' : 'text-zinc-100'}`}>
                  {sym.qualname}
                </span>
                {isCycle && (
                  <span className="inline-flex items-center gap-0.5 rounded border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 font-mono-code text-[9px] text-amber-300">
                    <RotateCcw className="h-2.5 w-2.5" /> cycle
                  </span>
                )}
                {isPassThrough && (
                  <span className="rounded border border-amber-500/25 bg-amber-500/10 px-1.5 py-0.5 font-mono-code text-[9px] text-amber-300">
                    via helper · {deepMatches} match{deepMatches === 1 ? '' : 'es'} inside
                  </span>
                )}
                {incomingEdge && renderEdgeContext(incomingEdge)}
              </div>

              <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px]">
                <button
                  type="button"
                  onClick={() => onOpenFile(sym.file_path)}
                  className="inline-flex items-center gap-1 font-mono-code text-[10px] text-zinc-500 hover:text-indigo-300"
                >
                  <FileCode2 className="h-2.5 w-2.5" />
                  {sym.file_path}:{sym.line}
                </button>
                {sym.docstring && (
                  <span className="truncate max-w-xl text-[11px] text-zinc-400">
                    {sym.docstring.split('\n')[0]}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <PriorityBadge level={sym.meta.priority.value} compact />
            <RoleBadge role={sym.meta.role.value} />
            <LayerBadge layer={sym.meta.layer.value} />
            <button
              type="button"
              onClick={() => {
                onSelectRoot(sym.id);
                setExpandedNodes(new Set([sym.id]));
              }}
              className="hidden group-hover:inline-flex h-5 w-5 items-center justify-center rounded border border-zinc-700 bg-zinc-800 text-zinc-400 hover:text-indigo-300"
              title="Set as root of call tree"
            >
              <Crosshair className="h-3 w-3" />
            </button>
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

        {canExpand && isExpanded && (
          <div className="mt-0.5">
            {visibleChildren.map((edge) => {
              const nextAnc = new Set(ancestors);
              nextAnc.add(symId);
              return renderNode(edge.to, depth + 1, `${pathKey}>${edge.to}`, nextAnc, edge);
            })}
            {skippedCount > 0 && !revealSkipped && (
              <button
                type="button"
                style={{ marginLeft: `${(depth + 1) * 20}px` }}
                onClick={() =>
                  setShowSkippedFor((prev) => {
                    const next = new Set(prev);
                    next.add(pathKey);
                    return next;
                  })
                }
                className="my-0.5 rounded border border-dashed border-zinc-700 px-2 py-0.5 font-mono-code text-[10px] text-zinc-500 hover:border-zinc-500 hover:text-zinc-300"
              >
                Show {skippedCount} filtered-out call{skippedCount === 1 ? '' : 's'}
              </button>
            )}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="flex h-full overflow-hidden">
      {/* Left Root / Entrypoints Picker */}
      <aside className="w-72 shrink-0 border-r border-zinc-800 bg-zinc-950/80 flex flex-col">
        <div className="border-b border-zinc-800 p-2.5 space-y-2">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
            Jump to Root Symbol
          </div>
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-zinc-500" />
            <input
              id="calltree-root-search"
              name="calltree-root-search"
              aria-label="Search any function or method"
              type="text"
              value={rootSearch}
              onChange={(e) => setRootSearch(e.target.value)}
              placeholder="Search any function or method..."
              className="w-full rounded-md border border-zinc-800 bg-zinc-900 py-1.5 pl-8 pr-2 text-xs text-zinc-200 placeholder-zinc-500 focus:border-indigo-500/60 focus:outline-none"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-2 space-y-3">
          {rootSearch.trim() ? (
            <div className="space-y-1">
              <div className="px-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                Matches ({matchingRootOptions.length})
              </div>
              {matchingRootOptions.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => {
                    onSelectRoot(s.id);
                    setExpandedNodes(new Set([s.id]));
                    setRootSearch('');
                  }}
                  className={`w-full rounded px-2 py-1.5 text-left transition ${
                    activeRoot === s.id ? 'bg-indigo-500/20 text-indigo-100' : 'hover:bg-zinc-800/70 text-zinc-300'
                  }`}
                >
                  <div className="truncate font-mono-code text-xs">{s.qualname}</div>
                  <div className="truncate font-mono-code text-[10px] text-zinc-500">{s.file_path}:{s.line}</div>
                </button>
              ))}
            </div>
          ) : (
            <div className="space-y-1">
              <div className="px-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                Entry Points ({entrypoints.length})
              </div>
              {entrypoints.map((ep) => (
                <button
                  key={ep.id}
                  type="button"
                  onClick={() => {
                    onSelectRoot(ep.id);
                    setExpandedNodes(new Set([ep.id]));
                  }}
                  className={`w-full rounded-md border px-2.5 py-2 text-left transition ${
                    activeRoot === ep.id
                      ? 'border-indigo-500/40 bg-indigo-500/15 text-indigo-100'
                      : 'border-transparent hover:border-zinc-800 hover:bg-zinc-900/70 text-zinc-300'
                  }`}
                >
                  <div className="flex items-center gap-1.5 font-mono-code text-[11px] font-medium text-rose-300 truncate">
                    <Zap className="h-3 w-3 shrink-0" />
                    {ep.label}
                  </div>
                  <div className="mt-0.5 truncate font-mono-code text-[10px] text-zinc-400">{ep.name}</div>
                  <div className="truncate font-mono-code text-[9px] text-zinc-600">{ep.file_path}:{ep.line}</div>
                </button>
              ))}
              {entrypoints.length === 0 && (
                <div className="px-2 py-4 text-xs text-zinc-500">
                  No HTTP route decorators detected. Use the search box above to pick any function as root.
                </div>
              )}
            </div>
          )}
        </div>
      </aside>

      {/* Main Call Tree Canvas */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Query Bar */}
        <div className="border-b border-zinc-800 bg-zinc-950/70 px-4 py-2.5 flex flex-wrap items-center gap-2">
          <label htmlFor="filter-min-priority" className="flex items-center gap-1.5 text-[11px] text-zinc-400">
            Min priority
            <select
              id="filter-min-priority"
              name="minPriority"
              value={query.minPriority}
              onChange={(e) => setQuery((q) => ({ ...q, minPriority: e.target.value as PriorityLevel }))}
              className="rounded border border-zinc-700 bg-zinc-900 pl-2 pr-3 py-1 text-xs text-zinc-200 focus:outline-none"
            >
              <option value="noise">All (incl. noise)</option>
              <option value="low">Low+</option>
              <option value="normal">Normal+</option>
              <option value="high">High+</option>
              <option value="critical">Critical only</option>
            </select>
          </label>

          <label htmlFor="filter-role" className="flex items-center gap-1.5 text-[11px] text-zinc-400">
            Role
            <select
              id="filter-role"
              name="role"
              value={query.role}
              onChange={(e) => setQuery((q) => ({ ...q, role: e.target.value }))}
              className="rounded border border-zinc-700 bg-zinc-900 pl-2 pr-3 py-1 text-xs text-zinc-200 focus:outline-none"
            >
              <option value="all">All roles</option>
              {allRoles.map((r) => (
                <option key={r} value={r}>{r}</option>
              ))}
            </select>
          </label>

          <label htmlFor="filter-layer" className="flex items-center gap-1.5 text-[11px] text-zinc-400">
            Layer
            <select
              id="filter-layer"
              name="layer"
              value={query.layer}
              onChange={(e) => setQuery((q) => ({ ...q, layer: e.target.value }))}
              className="rounded border border-zinc-700 bg-zinc-900 pl-2 pr-3 py-1 text-xs text-zinc-200 focus:outline-none"
            >
              <option value="all">All layers</option>
              {allLayers.map((l) => (
                <option key={l} value={l}>{l}</option>
              ))}
            </select>
          </label>

          <input
            id="filter-tag"
            name="tag"
            aria-label="Filter by tag"
            type="text"
            value={query.tag}
            onChange={(e) => setQuery((q) => ({ ...q, tag: e.target.value }))}
            placeholder="Tag (e.g. llm)"
            className="w-28 rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-xs text-zinc-200 placeholder-zinc-500 focus:outline-none"
          />

          <input
            id="filter-search"
            name="search"
            aria-label="Search calls"
            type="text"
            value={query.search}
            onChange={(e) => setQuery((q) => ({ ...q, search: e.target.value }))}
            placeholder="Search calls..."
            className="w-36 rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-xs text-zinc-200 placeholder-zinc-500 focus:outline-none"
          />

          <label htmlFor="filter-external" className="flex items-center gap-1.5 text-[11px] text-zinc-400 cursor-pointer ml-1">
            <input
              id="filter-external"
              name="showExternal"
              type="checkbox"
              checked={query.showExternal}
              onChange={(e) => setQuery((q) => ({ ...q, showExternal: e.target.checked }))}
              className="rounded border-zinc-700 bg-zinc-900 accent-indigo-500"
            />
            External
          </label>

          <div className="ml-auto flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => expandToDepth(3)}
              className="rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-[11px] text-zinc-300 hover:bg-zinc-800"
            >
              Expand 3
            </button>
            <button
              type="button"
              onClick={() => setExpandedNodes(activeRoot ? new Set([activeRoot]) : new Set())}
              className="rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-[11px] text-zinc-300 hover:bg-zinc-800"
            >
              Collapse
            </button>
            {!relaxed && (
              <button
                type="button"
                onClick={() => {
                  setQuery(DEFAULT_QUERY);
                  setShowSkippedFor(new Set());
                }}
                className="rounded border border-rose-500/30 bg-rose-500/10 px-2 py-1 text-[11px] text-rose-200 hover:bg-rose-500/20"
              >
                Reset
              </button>
            )}
          </div>
        </div>

        {/* Recursive Tree Output */}
        <div className="flex-1 overflow-y-auto p-4">
          {!activeRoot ? (
            <div className="flex h-full items-center justify-center text-sm text-zinc-500">
              <GitBranch className="mr-2 h-4 w-4" /> Select a root function to explore its call tree.
            </div>
          ) : (
            renderNode(activeRoot, 0, activeRoot, new Set(), null)
          )}
        </div>
      </div>
    </div>
  );
}
