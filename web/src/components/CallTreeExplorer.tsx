import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Code2,
  Copy,
  Crosshair,
  ExternalLink,
  FileCode2,
  GitBranch,
  Layers,
  List,
  Maximize2,
  Minus,
  Network,
  Plus,
  RotateCcw,
  Search,
  X,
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
import { parseSignature } from '../lib/parseSignature';
import { computeNaryTreeLayout, type LayoutNode } from '../lib/treeLayout';
import type { CallViewMode } from '../lib/urlState';
import { LayerBadge, PriorityBadge, priorityAccentColor, RoleBadge, TagPill } from './badges';

interface CallTreeExplorerProps {
  graph: GraphData;
  adj: AdjacencyIndex;
  entrypoints: EntryPoint[];
  rootId: string | null;
  focusId: string | null;
  viewMode: CallViewMode;
  query: CallTreeQuery;
  onQueryChange: (patch: Partial<CallTreeQuery>) => void;
  onResetQuery: () => void;
  onViewModeChange: (mode: CallViewMode) => void;
  onSelectRoot: (id: string) => void;
  onFocusChange: (id: string | null) => void;
  onPreviewFile: (path: string) => void;
  onOpenDefinition: (symId: string) => void;
  buildShareUrl: (rootId: string, focusId: string | null) => string;
}

export function CallTreeExplorer({
  graph,
  adj,
  entrypoints,
  rootId,
  focusId,
  viewMode,
  query,
  onQueryChange,
  onResetQuery,
  onViewModeChange,
  onSelectRoot,
  onFocusChange,
  onPreviewFile,
  onOpenDefinition,
  buildShareUrl,
}: CallTreeExplorerProps) {
  const activeRoot =
    rootId && graph.symbols[rootId]
      ? rootId
      : entrypoints[0]?.id ?? Object.keys(graph.symbols)[0] ?? null;

  const [rootSearch, setRootSearch] = useState('');
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [expandedKeys, setExpandedKeys] = useState<Set<string>>(() =>
    activeRoot ? new Set([activeRoot]) : new Set(),
  );
  const [revealedSkipped, setRevealedSkipped] = useState<Set<string>>(new Set());
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Pan & Zoom state for Canvas view
  const canvasWrapRef = useRef<HTMLDivElement>(null);
  const [pan, setPan] = useState({ x: 40, y: 28 });
  const [zoom, setZoom] = useState(0.92);
  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null);
  const anchorNodeRef = useRef<{ key: string; oldX: number; oldY: number } | null>(null);
  const panRef = useRef(pan);
  const zoomRef = useRef(zoom);
  panRef.current = pan;
  zoomRef.current = zoom;
  const [isDragging, setIsDragging] = useState(false);

  // Ensure root is always expanded when root changes
  useEffect(() => {
    if (!activeRoot) return;
    setExpandedKeys(new Set([activeRoot]));
    setRevealedSkipped(new Set());
  }, [activeRoot]);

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

  const descendantMatchCounts = useMemo(() => {
    if (!activeRoot) return new Map<string, number>();
    return computeDescendantMatchCounts(activeRoot, graph, adj, query);
  }, [activeRoot, graph, adj, query]);

  const relaxed = isQueryRelaxed(query);

  const layout = useMemo(() => {
    if (!activeRoot || viewMode !== 'canvas') return { nodes: [], groups: [], edges: [], width: 0, height: 0 };
    return computeNaryTreeLayout(
      activeRoot,
      graph,
      adj,
      query,
      descendantMatchCounts,
      expandedKeys,
      revealedSkipped,
    );
  }, [activeRoot, viewMode, graph, adj, query, descendantMatchCounts, expandedKeys, revealedSkipped]);

  // Compute dynamic min/max zoom so all nodes stay comfortably in view and never shrink to dust
  function getZoomBounds() {
    const wrap = canvasWrapRef.current;
    if (!wrap || !layout.width || !layout.height) return { minZoom: 0.45, maxZoom: 1.35, fitZoom: 0.85 };
    const vw = wrap.clientWidth || 900;
    const vh = wrap.clientHeight || 600;
    const pad = 56;
    const fitZoom = Math.min(1.0, Math.max(0.22, Math.min((vw - pad) / layout.width, (vh - pad) / layout.height)));
    const minZoom = Number(Math.max(0.22, fitZoom * 0.92).toFixed(2));
    return { minZoom, maxZoom: 1.35, fitZoom: Number(fitZoom.toFixed(2)) };
  }

  // Clamp pan so at least a generous portion of the tree bounding box stays inside the viewport
  function clampPan(nextPan: { x: number; y: number }, z: number): { x: number; y: number } {
    const wrap = canvasWrapRef.current;
    if (!wrap || !layout.width || !layout.height) return nextPan;
    const vw = wrap.clientWidth || 900;
    const vh = wrap.clientHeight || 600;
    const tw = layout.width * z;
    const th = layout.height * z;
    const keepX = Math.min(200, Math.max(80, tw * 0.35), vw * 0.4);
    const keepY = Math.min(160, Math.max(70, th * 0.35), vh * 0.4);

    const minX = keepX - tw;
    const maxX = vw - keepX;
    const minY = keepY - th;
    const maxY = vh - keepY;

    return {
      x: Math.round(Math.min(maxX, Math.max(minX, nextPan.x))),
      y: Math.round(Math.min(maxY, Math.max(minY, nextPan.y))),
    };
  }

  // Center root node whenever root switches in canvas view
  useEffect(() => {
    if (viewMode !== 'canvas' || !layout.nodes.length) return;
    const wrap = canvasWrapRef.current;
    const rootNode = layout.nodes[0];
    if (!wrap || !rootNode) return;
    const w = wrap.clientWidth || 900;
    const { fitZoom } = getZoomBounds();
    const startZoom = Math.min(0.95, Math.max(fitZoom, 0.72));
    setZoom(startZoom);
    setPan(
      clampPan(
        {
          x: Math.round(w / 2 - (rootNode.x + rootNode.width / 2) * startZoom),
          y: 28,
        },
        startZoom,
      ),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeRoot, viewMode]);

  function fitCanvas() {
    const wrap = canvasWrapRef.current;
    if (!wrap || !layout.width || !layout.height) return;
    const w = wrap.clientWidth || 900;
    const h = wrap.clientHeight || 600;
    const { fitZoom } = getZoomBounds();
    setZoom(fitZoom);
    setPan(
      clampPan(
        {
          x: Math.round((w - layout.width * fitZoom) / 2),
          y: Math.max(20, Math.round((h - layout.height * fitZoom) / 2)),
        },
        fitZoom,
      ),
    );
  }

  // Keep clicked node visually anchored on screen when expanding/collapsing wide subtrees
  useLayoutEffect(() => {
    const anchor = anchorNodeRef.current;
    if (!anchor || viewMode !== 'canvas') return;
    anchorNodeRef.current = null;
    const nextNode = layout.nodes.find((n) => n.key === anchor.key);
    if (!nextNode) return;
    const dx = (anchor.oldX - nextNode.x) * zoomRef.current;
    const dy = (anchor.oldY - nextNode.y) * zoomRef.current;
    if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) {
      setPan((p) => clampPan({ x: p.x + dx, y: p.y + dy }, zoomRef.current));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layout, viewMode]);

  // Re-clamp pan/zoom whenever layout shrinks (e.g. collapsing a subtree or applying a filter)
  useEffect(() => {
    if (viewMode !== 'canvas' || !layout.nodes.length) return;
    const { minZoom, maxZoom } = getZoomBounds();
    const clampedZ = Math.min(maxZoom, Math.max(minZoom, zoomRef.current));
    if (clampedZ !== zoomRef.current) setZoom(clampedZ);
    setPan((p) => clampPan(p, clampedZ));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layout.width, layout.height, viewMode]);

  // Attach non-passive wheel listener with strict min/max zoom & pan bounds
  useEffect(() => {
    const el = canvasWrapRef.current;
    if (!el || viewMode !== 'canvas') return;
    function onWheel(e: WheelEvent) {
      e.preventDefault();
      const { minZoom, maxZoom } = getZoomBounds();
      if (e.ctrlKey || e.metaKey) {
        const curZoom = zoomRef.current;
        const curPan = panRef.current;
        const factor = e.deltaY < 0 ? 1.1 : 0.9;
        const nextZoom = Number(Math.min(maxZoom, Math.max(minZoom, curZoom * factor)).toFixed(2));
        const rect = el!.getBoundingClientRect();
        const mx = e.clientX - rect.left;
        const my = e.clientY - rect.top;
        const targetPan = {
          x: mx - ((mx - curPan.x) / curZoom) * nextZoom,
          y: my - ((my - curPan.y) / curZoom) * nextZoom,
        };
        setZoom(nextZoom);
        setPan(clampPan(targetPan, nextZoom));
      } else {
        setPan((p) => clampPan({ x: p.x - e.deltaX, y: p.y - e.deltaY }, zoomRef.current));
      }
    }
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewMode, activeRoot, layout.width, layout.height]);

  function toggleExpand(key: string, currentNode?: LayoutNode) {
    if (currentNode) {
      anchorNodeRef.current = { key, oldX: currentNode.x, oldY: currentNode.y };
    }
    setExpandedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function expandToDepth(targetDepth: number) {
    if (!activeRoot) return;
    const next = new Set<string>();
    function walk(symId: string, depth: number, key: string, ancestors: Set<string>) {
      if (depth >= targetDepth) return;
      next.add(key);
      const out = countUniqueEdges(adj.outgoing.get(symId) ?? [], query.showExternal);
      for (const edge of out) {
        if (edge.to.startsWith('ext::') || ancestors.has(edge.to)) continue;
        const sym = graph.symbols[edge.to];
        if (!sym) continue;
        if (!relaxed && !matchesQuery(sym, query) && (descendantMatchCounts.get(edge.to) ?? 0) === 0) continue;
        const nextAnc = new Set(ancestors);
        nextAnc.add(edge.to);
        walk(edge.to, depth + 1, `${key}>${edge.to}`, nextAnc);
      }
    }
    walk(activeRoot, 0, activeRoot, new Set([activeRoot]));
    setExpandedKeys(next);
  }

  function toggleTagFilter(t: string) {
    onQueryChange({ tag: query.tag.toLowerCase() === t.toLowerCase() ? '' : t });
  }

  function toggleRoleFilter(r: string) {
    onQueryChange({ role: query.role === r ? 'all' : r });
  }

  function toggleLayerFilter(l: string) {
    onQueryChange({ layer: query.layer === l ? 'all' : l });
  }

  function applyPriorityFilter(p: PriorityLevel) {
    onQueryChange({ minPriority: query.minPriority === p ? 'noise' : p });
  }

  async function copyNodeLink(symId: string) {
    if (!activeRoot) return;
    try {
      await navigator.clipboard.writeText(window.location.origin + buildShareUrl(activeRoot, symId));
      setCopiedKey(symId);
      setTimeout(() => setCopiedKey(null), 1500);
    } catch {
      // ignore
    }
  }

  const matchingRootOptions = useMemo(() => {
    const q = rootSearch.trim().toLowerCase();
    if (!q) return [];
    return Object.values(graph.symbols)
      .filter((s) => s.qualname.toLowerCase().includes(q) || s.file_path.toLowerCase().includes(q))
      .slice(0, 30);
  }, [graph, rootSearch]);

  const focusedSym = focusId && graph.symbols[focusId] ? graph.symbols[focusId] : null;

  // ── Canvas Pointer Handlers ──
  function handleCanvasMouseDown(e: React.MouseEvent) {
    if (e.button !== 0) return;
    if ((e.target as HTMLElement).closest('[data-tree-interactive]')) return;
    dragRef.current = { startX: e.clientX, startY: e.clientY, origX: pan.x, origY: pan.y };
    setIsDragging(true);
  }

  function handleCanvasMouseMove(e: React.MouseEvent) {
    if (!dragRef.current) return;
    setPan(
      clampPan(
        {
          x: dragRef.current.origX + (e.clientX - dragRef.current.startX),
          y: dragRef.current.origY + (e.clientY - dragRef.current.startY),
        },
        zoomRef.current,
      ),
    );
  }

  function handleCanvasMouseUp() {
    dragRef.current = null;
    setIsDragging(false);
  }

  // ── Render One N-ary Canvas Node ──
  function renderCanvasNode(node: LayoutNode) {
    if (node.isExternal) {
      const ext = graph.external_nodes[node.symId];
      return (
        <div
          key={node.key}
          data-tree-interactive
          style={{
            position: 'absolute',
            left: node.x,
            top: node.y,
            width: node.width,
            height: node.height,
            background: 'var(--surface-sunk)',
            border: '1px dashed var(--border-strong)',
            color: 'var(--text-muted)',
          }}
          className="rounded-lg px-3 py-2 flex items-center gap-2"
        >
          <ExternalLink className="h-3.5 w-3.5 shrink-0" />
          <div className="min-w-0">
            <div className="truncate font-mono-code text-[11px] font-medium">
              {ext?.name ?? node.symId.slice(5)}
            </div>
            <div className="font-mono-code text-[9px] uppercase tracking-wider">external boundary</div>
          </div>
        </div>
      );
    }

    const sym = graph.symbols[node.symId];
    if (!sym) return null;
    const parsed = parseSignature(sym.signature);
    const isFocused = focusId === sym.id;
    const isRoot = node.depth === 0;
    const canToggle = !node.isCycle && (node.visibleChildren > 0 || node.skippedChildren > 0);
    const accentStrip = priorityAccentColor(sym.meta.priority.value);

    return (
      <div
        key={node.key}
        data-tree-interactive
        onClick={() => onFocusChange(isFocused ? null : sym.id)}
        style={{
          position: 'absolute',
          left: node.x,
          top: node.y,
          width: node.width,
          height: node.height,
          background: node.isPassThrough ? 'var(--surface-sunk)' : 'var(--surface)',
          border: isFocused
            ? '1.5px solid var(--accent)'
            : isRoot
              ? '1.5px solid var(--border-strong)'
              : node.isPassThrough
                ? '1px dashed var(--border-strong)'
                : '1px solid var(--border)',
          boxShadow: isFocused
            ? '0 0 0 3px var(--accent-soft), var(--shadow-card)'
            : 'var(--shadow-card)',
          opacity: node.isPassThrough ? 0.8 : 1,
        }}
        className="rounded-xl overflow-visible cursor-pointer transition-[border-color,box-shadow] select-none hover:border-[var(--border-strong)]"
      >
        {/* Left priority accent strip */}
        <div
          style={{ background: accentStrip }}
          className="absolute left-0 top-2.5 bottom-2.5 w-[3px] rounded-r-full"
        />

        <div className="h-full flex flex-col justify-between px-3.5 py-2.5">
          {/* Top row: Function Name + micro flags */}
          <div className="min-w-0">
            <div className="flex items-center justify-between gap-1.5">
              <div className="flex items-center gap-1 min-w-0">
                {sym.is_entrypoint && (
                  <Zap className="h-3 w-3 shrink-0" style={{ color: 'var(--critical)' }} />
                )}
                {parsed.isAsync && (
                  <span
                    className="shrink-0 rounded px-1 py-0.5 font-mono-code text-[8px] font-semibold uppercase leading-none"
                    style={{ background: 'var(--sky-soft)', color: 'var(--sky)' }}
                  >
                    async
                  </span>
                )}
                <span
                  className="truncate font-mono-code text-[12px] font-semibold"
                  style={{ color: 'var(--text)' }}
                  title={sym.qualname}
                >
                  {sym.qualname}
                </span>
              </div>
              {node.isCycle && (
                <span
                  className="inline-flex shrink-0 items-center gap-0.5 rounded px-1 py-0.5 font-mono-code text-[9px]"
                  style={{ background: 'var(--high-soft)', color: 'var(--high)' }}
                >
                  <RotateCcw className="h-2.5 w-2.5" />
                </span>
              )}
            </div>

            {/* Signature: Params -> Return Type */}
            <div
              className="mt-1 truncate font-mono-code text-[10px]"
              style={{ color: 'var(--text-secondary)' }}
              title={sym.signature}
            >
              <span>{parsed.paramsCompact}</span>
              {parsed.returnType && (
                <span style={{ color: 'var(--teal)' }}> → {parsed.returnType}</span>
              )}
            </div>
          </div>

          {/* Bottom row: clickable file + role pill */}
          <div className="flex items-center justify-between gap-2 pt-1" style={{ borderTop: '1px solid var(--border)' }}>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onPreviewFile(sym.file_path);
              }}
              className="truncate font-mono-code text-[10px] hover:underline text-left"
              style={{ color: 'var(--text-muted)' }}
              title={`Preview ${sym.file_path}`}
            >
              {sym.file_path.split('/').pop()}:{sym.line}
            </button>

            <div className="flex items-center gap-1 shrink-0">
              {node.isPassThrough ? (
                <span
                  className="rounded px-1.5 py-0.5 font-mono-code text-[9px]"
                  style={{ background: 'var(--high-soft)', color: 'var(--high)' }}
                >
                  {node.deepMatches} match{node.deepMatches === 1 ? '' : 'es'}
                </span>
              ) : (
                <RoleBadge
                  role={sym.meta.role.value}
                  active={query.role === sym.meta.role.value}
                  onClick={() => toggleRoleFilter(sym.meta.role.value)}
                />
              )}
            </div>
          </div>
        </div>

        {/* Bottom Expand / Collapse Handle Pill */}
        {canToggle && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              toggleExpand(node.key, node);
            }}
            style={{
              background: node.isExpanded ? 'var(--surface)' : 'var(--accent)',
              color: node.isExpanded ? 'var(--text-secondary)' : 'var(--accent-contrast)',
              border: `1px solid ${node.isExpanded ? 'var(--border-strong)' : 'var(--accent)'}`,
            }}
            className="absolute -bottom-3 left-1/2 -translate-x-1/2 inline-flex h-5 items-center gap-0.5 rounded-full px-2 font-mono-code text-[10px] font-semibold shadow-sm transition hover:scale-105 cursor-pointer"
            title={
              node.isExpanded
                ? 'Collapse subtree'
                : `Expand ${node.visibleChildren} call${node.visibleChildren === 1 ? '' : 's'}${node.skippedChildren ? ` (${node.skippedChildren} filtered)` : ''}`
            }
          >
            {node.isExpanded ? (
              <Minus className="h-2.5 w-2.5" />
            ) : (
              <>
                <Plus className="h-2.5 w-2.5" />
                {node.visibleChildren || node.skippedChildren}
              </>
            )}
          </button>
        )}
      </div>
    );
  }

  // ── Zero-Shift Outline Mode Row ──
  function renderOutlineNode(
    symId: string,
    depth: number,
    pathKey: string,
    ancestors: Set<string>,
    incomingEdge: CallEdge | null,
  ) {
    if (symId.startsWith('ext::')) {
      const ext = graph.external_nodes[symId];
      return (
        <div
          key={pathKey}
          style={{
            marginLeft: `${depth * 20}px`,
            background: 'var(--surface-sunk)',
            border: '1px dashed var(--border-strong)',
            color: 'var(--text-muted)',
          }}
          className="my-1 flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs"
        >
          <ExternalLink className="h-3 w-3 shrink-0" />
          <span className="font-mono-code truncate">{ext?.name ?? symId.slice(5)}</span>
          <span className="rounded px-1.5 py-0.5 font-mono-code text-[9px] uppercase" style={{ border: '1px solid var(--border)' }}>
            external
          </span>
        </div>
      );
    }

    const sym = graph.symbols[symId];
    if (!sym) return null;
    const parsed = parseSignature(sym.signature);
    const isCycle = incomingEdge !== null && ancestors.has(symId);
    const directMatch = relaxed || matchesQuery(sym, query);
    const deepMatches = descendantMatchCounts.get(symId) ?? 0;
    const isPassThrough = !directMatch && deepMatches > 0;
    const rawOut = countUniqueEdges(adj.outgoing.get(symId) ?? [], query.showExternal);
    const revealAll = revealedSkipped.has(pathKey);

    const visibleChildren: CallEdge[] = [];
    let skippedCount = 0;
    for (const edge of rawOut) {
      if (edge.to.startsWith('ext::')) {
        if (query.showExternal) visibleChildren.push(edge);
        continue;
      }
      const childSym = graph.symbols[edge.to];
      if (!childSym) continue;
      if (relaxed || revealAll || matchesQuery(childSym, query) || (descendantMatchCounts.get(edge.to) ?? 0) > 0) {
        visibleChildren.push(edge);
      } else {
        skippedCount += 1;
      }
    }

    const canExpand = !isCycle && depth < query.maxDepth && (visibleChildren.length > 0 || skippedCount > 0);
    const isExpanded = expandedKeys.has(pathKey);
    const isFocused = focusId === sym.id;

    return (
      <div key={pathKey} className="my-1">
        <div
          onClick={() => onFocusChange(isFocused ? null : sym.id)}
          style={{
            marginLeft: `${depth * 20}px`,
            background: isFocused ? 'var(--accent-soft)' : isPassThrough ? 'var(--surface-sunk)' : 'var(--surface)',
            border: isFocused
              ? '1px solid var(--accent-border)'
              : isPassThrough
                ? '1px dashed var(--border-strong)'
                : '1px solid var(--border)',
            borderLeft: `3px solid ${priorityAccentColor(sym.meta.priority.value)}`,
            opacity: isPassThrough ? 0.78 : 1,
          }}
          className="group flex items-center justify-between gap-3 rounded-lg px-3 py-2 cursor-pointer transition-colors hover:bg-[var(--surface-hover)]"
        >
          <div className="min-w-0 flex items-center gap-2">
            {canExpand ? (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  toggleExpand(pathKey);
                }}
                className="shrink-0 rounded p-0.5 transition hover:bg-[var(--surface-sunk)]"
                style={{ color: 'var(--text-muted)' }}
              >
                {isExpanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
              </button>
            ) : (
              <span className="inline-block h-4 w-4 shrink-0" />
            )}

            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                {sym.is_entrypoint && (
                  <Zap className="h-3 w-3 shrink-0" style={{ color: 'var(--critical)' }} />
                )}
                <span className="font-mono-code text-xs font-semibold" style={{ color: 'var(--text)' }}>
                  {sym.qualname}
                </span>
                <span className="font-mono-code text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                  {parsed.paramsCompact}
                </span>
                {parsed.returnType && (
                  <span className="font-mono-code text-[11px]" style={{ color: 'var(--teal)' }}>
                    → {parsed.returnType}
                  </span>
                )}
                {isCycle && (
                  <span
                    className="rounded px-1.5 py-0.5 font-mono-code text-[9px]"
                    style={{ background: 'var(--high-soft)', color: 'var(--high)' }}
                  >
                    cycle
                  </span>
                )}
                {isPassThrough && (
                  <span
                    className="rounded px-1.5 py-0.5 font-mono-code text-[9px]"
                    style={{ background: 'var(--high-soft)', color: 'var(--high)' }}
                  >
                    via helper · {deepMatches} match{deepMatches === 1 ? '' : 'es'}
                  </span>
                )}
              </div>

              <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px]">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onPreviewFile(sym.file_path);
                  }}
                  className="inline-flex items-center gap-1 font-mono-code text-[10px] hover:underline"
                  style={{ color: 'var(--accent)' }}
                >
                  <FileCode2 className="h-2.5 w-2.5" />
                  {sym.file_path}:{sym.line}
                </button>
                {incomingEdge?.awaited && (
                  <span className="font-mono-code text-[9px]" style={{ color: 'var(--sky)' }}>
                    await
                  </span>
                )}
                {incomingEdge?.in_loop && (
                  <span className="font-mono-code text-[9px]" style={{ color: 'var(--high)' }}>
                    loop
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Right Action Column — fixed width slot so hovering NEVER shifts layout */}
          <div className="flex shrink-0 items-center gap-1.5">
            <PriorityBadge
              level={sym.meta.priority.value}
              active={query.minPriority === sym.meta.priority.value}
              onClick={() => applyPriorityFilter(sym.meta.priority.value)}
            />
            <RoleBadge
              role={sym.meta.role.value}
              active={query.role === sym.meta.role.value}
              onClick={() => toggleRoleFilter(sym.meta.role.value)}
            />
            <LayerBadge
              layer={sym.meta.layer.value}
              active={query.layer === sym.meta.layer.value}
              onClick={() => toggleLayerFilter(sym.meta.layer.value)}
            />
            {/* Reserved fixed slot (zero shift!) */}
            <div className="flex items-center gap-1 w-[52px] justify-end">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectRoot(sym.id);
                }}
                className="cm-btn inline-flex h-6 w-6 items-center justify-center rounded opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity"
                title="Trace as root"
              >
                <Crosshair className="h-3 w-3" />
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenDefinition(sym.id);
                }}
                className="cm-btn inline-flex h-6 w-6 items-center justify-center rounded opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity"
                title="View definition"
              >
                <Code2 className="h-3 w-3" />
              </button>
            </div>
          </div>
        </div>

        {canExpand && isExpanded && (
          <div>
            {visibleChildren.map((edge) => {
              const nextAnc = new Set(ancestors);
              nextAnc.add(symId);
              return renderOutlineNode(edge.to, depth + 1, `${pathKey}>${edge.to}`, nextAnc, edge);
            })}
            {skippedCount > 0 && !revealAll && (
              <button
                type="button"
                style={{ marginLeft: `${(depth + 1) * 20}px`, borderColor: 'var(--border-strong)', color: 'var(--text-muted)' }}
                onClick={() =>
                  setRevealedSkipped((prev) => {
                    const next = new Set(prev);
                    next.add(pathKey);
                    return next;
                  })
                }
                className="my-1 rounded border border-dashed px-2.5 py-1 font-mono-code text-[10px] transition hover:text-[var(--text)]"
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
      {/* Left Entrypoint & Symbol Sidebar */}
      {sidebarOpen && (
        <aside
          className="w-64 shrink-0 flex flex-col overflow-hidden"
          style={{ background: 'var(--surface)', borderRight: '1px solid var(--border)' }}
        >
          <div className="p-2.5 space-y-2" style={{ borderBottom: '1px solid var(--border)' }}>
            <div className="flex items-center justify-between">
              <span
                className="text-[10px] font-semibold uppercase tracking-wider"
                style={{ color: 'var(--text-muted)' }}
              >
                Roots &amp; Entrypoints
              </span>
              <button
                type="button"
                onClick={() => setSidebarOpen(false)}
                className="rounded p-0.5 hover:bg-[var(--surface-hover)]"
                style={{ color: 'var(--text-muted)' }}
                title="Hide sidebar"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5"
                style={{ color: 'var(--text-muted)' }}
              />
              <input
                id="calltree-root-search"
                name="calltreeRootSearch"
                aria-label="Search any function or method"
                type="text"
                value={rootSearch}
                onChange={(e) => setRootSearch(e.target.value)}
                placeholder="Jump to any symbol..."
                className="cm-input w-full rounded-md py-1.5 pl-8 pr-2 text-xs"
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-2 space-y-1">
            {rootSearch.trim() ? (
              matchingRootOptions.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => {
                    onSelectRoot(s.id);
                    onFocusChange(null);
                    setRootSearch('');
                  }}
                  style={
                    activeRoot === s.id
                      ? { background: 'var(--accent-soft)', color: 'var(--accent)', borderColor: 'var(--accent-border)' }
                      : { borderColor: 'transparent', color: 'var(--text)' }
                  }
                  className="w-full rounded-md border px-2.5 py-1.5 text-left transition hover:bg-[var(--surface-hover)]"
                >
                  <div className="truncate font-mono-code text-xs font-medium">{s.qualname}</div>
                  <div className="truncate font-mono-code text-[10px]" style={{ color: 'var(--text-muted)' }}>
                    {s.file_path}:{s.line}
                  </div>
                </button>
              ))
            ) : (
              entrypoints.map((ep) => {
                const isActive = activeRoot === ep.id;
                return (
                  <button
                    key={ep.id}
                    type="button"
                    onClick={() => {
                      onSelectRoot(ep.id);
                      onFocusChange(null);
                    }}
                    style={
                      isActive
                        ? { background: 'var(--accent-soft)', borderColor: 'var(--accent-border)' }
                        : { borderColor: 'transparent' }
                    }
                    className="w-full rounded-lg border px-2.5 py-2 text-left transition hover:bg-[var(--surface-hover)]"
                  >
                    <div
                      className="flex items-center gap-1.5 font-mono-code text-[11px] font-semibold truncate"
                      style={{ color: isActive ? 'var(--accent)' : 'var(--critical)' }}
                    >
                      <Zap className="h-3 w-3 shrink-0" />
                      {ep.label}
                    </div>
                    <div
                      className="mt-0.5 truncate font-mono-code text-[10px]"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      {ep.name}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </aside>
      )}

      {/* Main Workspace */}
      <div className="relative flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Toolbar */}
        <div
          className="flex flex-wrap items-center gap-2 px-3.5 py-2"
          style={{ background: 'var(--surface)', borderBottom: '1px solid var(--border)' }}
        >
          {!sidebarOpen && (
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="cm-btn inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs"
            >
              <Layers className="h-3.5 w-3.5" /> Roots
            </button>
          )}

          {/* View Mode Segmented Switch */}
          <div
            className="inline-flex rounded-md p-0.5"
            style={{ background: 'var(--surface-sunk)', border: '1px solid var(--border)' }}
          >
            <button
              type="button"
              onClick={() => onViewModeChange('canvas')}
              style={
                viewMode === 'canvas'
                  ? { background: 'var(--surface)', color: 'var(--text)', boxShadow: 'var(--shadow-card)' }
                  : { color: 'var(--text-muted)' }
              }
              className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium transition"
            >
              <Network className="h-3 w-3" /> Canvas
            </button>
            <button
              type="button"
              onClick={() => onViewModeChange('outline')}
              style={
                viewMode === 'outline'
                  ? { background: 'var(--surface)', color: 'var(--text)', boxShadow: 'var(--shadow-card)' }
                  : { color: 'var(--text-muted)' }
              }
              className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium transition"
            >
              <List className="h-3 w-3" /> Outline
            </button>
          </div>

          <div className="h-4 w-px mx-0.5" style={{ background: 'var(--border)' }} />

          {/* Filters */}
          <label htmlFor="filter-min-priority" className="flex items-center gap-1.5 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
            Priority
            <select
              id="filter-min-priority"
              name="minPriority"
              value={query.minPriority}
              onChange={(e) => onQueryChange({ minPriority: e.target.value as PriorityLevel })}
              className="cm-input rounded-md pl-2 pr-3 py-1 text-xs"
            >
              <option value="noise">All</option>
              <option value="low">Low+</option>
              <option value="normal">Normal+</option>
              <option value="high">High+</option>
              <option value="critical">Critical</option>
            </select>
          </label>

          <label htmlFor="filter-role" className="flex items-center gap-1.5 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
            Role
            <select
              id="filter-role"
              name="role"
              value={query.role}
              onChange={(e) => onQueryChange({ role: e.target.value })}
              className="cm-input rounded-md pl-2 pr-3 py-1 text-xs"
            >
              <option value="all">All</option>
              {allRoles.map((r) => (
                <option key={r} value={r}>{r}</option>
              ))}
            </select>
          </label>

          <label htmlFor="filter-layer" className="flex items-center gap-1.5 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
            Layer
            <select
              id="filter-layer"
              name="layer"
              value={query.layer}
              onChange={(e) => onQueryChange({ layer: e.target.value })}
              className="cm-input rounded-md pl-2 pr-3 py-1 text-xs"
            >
              <option value="all">All</option>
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
            onChange={(e) => onQueryChange({ tag: e.target.value })}
            placeholder="#tag"
            className="cm-input w-24 rounded-md px-2 py-1 text-xs"
          />

          <input
            id="filter-search"
            name="search"
            aria-label="Search calls"
            type="text"
            value={query.search}
            onChange={(e) => onQueryChange({ search: e.target.value })}
            placeholder="Search..."
            className="cm-input w-32 rounded-md px-2 py-1 text-xs"
          />

          <label
            htmlFor="filter-external"
            className="flex items-center gap-1.5 text-[11px] cursor-pointer"
            style={{ color: 'var(--text-secondary)' }}
          >
            <input
              id="filter-external"
              name="showExternal"
              type="checkbox"
              checked={query.showExternal}
              onChange={(e) => onQueryChange({ showExternal: e.target.checked })}
              style={{ accentColor: 'var(--accent)' }}
            />
            External
          </label>

          <div className="ml-auto flex items-center gap-1.5">
            <button type="button" onClick={() => expandToDepth(2)} className="cm-btn rounded-md px-2 py-1 text-[11px]">
              Depth 2
            </button>
            <button
              type="button"
              onClick={() => setExpandedKeys(activeRoot ? new Set([activeRoot]) : new Set())}
              className="cm-btn rounded-md px-2 py-1 text-[11px]"
            >
              Collapse
            </button>
            {!relaxed && (
              <button
                type="button"
                onClick={() => {
                  onResetQuery();
                  setRevealedSkipped(new Set());
                }}
                style={{
                  background: 'var(--critical-soft)',
                  borderColor: 'var(--critical-border)',
                  color: 'var(--critical)',
                }}
                className="rounded-md border px-2 py-1 text-[11px] font-medium"
              >
                Reset
              </button>
            )}
          </div>
        </div>

        {/* Active Filter Pills Strip (shows clickable active pills clearly) */}
        {!relaxed && (
          <div
            className="flex flex-wrap items-center gap-1.5 px-3.5 py-1.5 text-[11px]"
            style={{ background: 'var(--surface-sunk)', borderBottom: '1px solid var(--border)' }}
          >
            <span className="font-mono-code text-[10px] uppercase tracking-wider mr-1" style={{ color: 'var(--text-muted)' }}>
              Active:
            </span>
            {query.minPriority !== 'noise' && (
              <button
                type="button"
                onClick={() => onQueryChange({ minPriority: 'noise' })}
                className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-mono-code text-[10px]"
                style={{ background: 'var(--accent-soft)', color: 'var(--accent)', border: '1px solid var(--accent-border)' }}
              >
                priority ≥ {query.minPriority} <X className="h-2.5 w-2.5" />
              </button>
            )}
            {query.role !== 'all' && (
              <button
                type="button"
                onClick={() => onQueryChange({ role: 'all' })}
                className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-mono-code text-[10px]"
                style={{ background: 'var(--accent-soft)', color: 'var(--accent)', border: '1px solid var(--accent-border)' }}
              >
                role: {query.role} <X className="h-2.5 w-2.5" />
              </button>
            )}
            {query.layer !== 'all' && (
              <button
                type="button"
                onClick={() => onQueryChange({ layer: 'all' })}
                className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-mono-code text-[10px]"
                style={{ background: 'var(--accent-soft)', color: 'var(--accent)', border: '1px solid var(--accent-border)' }}
              >
                layer: {query.layer} <X className="h-2.5 w-2.5" />
              </button>
            )}
            {query.tag && (
              <button
                type="button"
                onClick={() => onQueryChange({ tag: '' })}
                className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-mono-code text-[10px]"
                style={{ background: 'var(--accent-soft)', color: 'var(--accent)', border: '1px solid var(--accent-border)' }}
              >
                #{query.tag} <X className="h-2.5 w-2.5" />
              </button>
            )}
            {query.search && (
              <button
                type="button"
                onClick={() => onQueryChange({ search: '' })}
                className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-mono-code text-[10px]"
                style={{ background: 'var(--accent-soft)', color: 'var(--accent)', border: '1px solid var(--accent-border)' }}
              >
                "{query.search}" <X className="h-2.5 w-2.5" />
              </button>
            )}
          </div>
        )}

        {/* Canvas or Outline Viewport */}
        {!activeRoot ? (
          <div className="flex flex-1 items-center justify-center text-sm" style={{ color: 'var(--text-muted)' }}>
            <GitBranch className="mr-2 h-4 w-4" /> Select a root function to explore.
          </div>
        ) : viewMode === 'canvas' ? (
          <div
            ref={canvasWrapRef}
            onMouseDown={handleCanvasMouseDown}
            onMouseMove={handleCanvasMouseMove}
            onMouseUp={handleCanvasMouseUp}
            onMouseLeave={handleCanvasMouseUp}
            className={`canvas-dots relative flex-1 overflow-hidden select-none ${isDragging ? 'cursor-grabbing' : 'cursor-grab'}`}
          >
            {/* Transformed N-ary Tree World */}
            <div
              style={{
                position: 'absolute',
                left: 0,
                top: 0,
                width: layout.width,
                height: layout.height,
                transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
                transformOrigin: '0 0',
              }}
            >
              {/* Curved SVG Edges */}
              <svg
                width={layout.width}
                height={layout.height}
                className="pointer-events-none absolute inset-0"
              >
                {layout.edges.map((e) => {
                  const midY = (e.y1 + e.y2) / 2;
                  const d = `M ${e.x1} ${e.y1} C ${e.x1} ${midY}, ${e.x2} ${midY}, ${e.x2} ${e.y2}`;
                  return (
                    <g key={e.id}>
                      <path
                        d={d}
                        fill="none"
                        stroke={e.isCycle ? 'var(--high)' : 'var(--edge-stroke)'}
                        strokeWidth={1.6}
                        strokeDasharray={e.isPassThrough || e.isCycle ? '5 4' : undefined}
                      />
                      {/* Edge pill only for meaningful async / loop */}
                      {(e.awaited || e.inLoop) && (
                        <text
                          x={(e.x1 + e.x2) / 2}
                          y={midY - 4}
                          textAnchor="middle"
                          fontSize="9"
                          fontFamily="ui-monospace, monospace"
                          fill={e.awaited ? 'var(--sky)' : 'var(--high)'}
                        >
                          {e.awaited && e.inLoop ? 'await·loop' : e.awaited ? 'await' : 'loop'}
                        </text>
                      )}
                    </g>
                  );
                })}
              </svg>

              {/* Group Grid Containers (for wide fan-outs >= 6 sibling calls) */}
              {layout.groups.map((g) => (
                <div
                  key={g.key}
                  style={{
                    position: 'absolute',
                    left: g.x,
                    top: g.y,
                    width: g.width,
                    height: g.height,
                    background: 'var(--surface-sunk)',
                    border: '1px solid var(--border-strong)',
                  }}
                  className="rounded-2xl pointer-events-none"
                >
                  <div
                    className="flex items-center justify-between px-4 h-[30px] font-mono-code text-[10px] font-semibold uppercase tracking-wider"
                    style={{
                      color: 'var(--text-muted)',
                      borderBottom: '1px dashed var(--border)',
                    }}
                  >
                    <span>{g.label}</span>
                    <span>click any card to inspect or expand</span>
                  </div>
                </div>
              ))}

              {/* Node Cards */}
              {layout.nodes.map((node) => renderCanvasNode(node))}
            </div>

            {/* Bottom-Left Canvas Zoom Controls */}
            <div
              className="cm-card absolute bottom-4 left-4 flex items-center gap-1 rounded-lg px-1.5 py-1"
              data-tree-interactive
            >
              <button
                type="button"
                onClick={() => {
                  const { minZoom } = getZoomBounds();
                  const nextZ = Number(Math.max(minZoom, zoom - 0.1).toFixed(2));
                  setZoom(nextZ);
                  setPan((p) => clampPan(p, nextZ));
                }}
                className="rounded p-1 hover:bg-[var(--surface-hover)]"
                title="Zoom out (clamped to fit tree)"
              >
                <Minus className="h-3.5 w-3.5" />
              </button>
              <span className="w-10 text-center font-mono-code text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                {Math.round(zoom * 100)}%
              </span>
              <button
                type="button"
                onClick={() => {
                  const { maxZoom } = getZoomBounds();
                  const nextZ = Number(Math.min(maxZoom, zoom + 0.1).toFixed(2));
                  setZoom(nextZ);
                  setPan((p) => clampPan(p, nextZ));
                }}
                className="rounded p-1 hover:bg-[var(--surface-hover)]"
                title="Zoom in"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
              <div className="mx-0.5 h-4 w-px" style={{ background: 'var(--border)' }} />
              <button
                type="button"
                onClick={fitCanvas}
                className="rounded px-2 py-1 text-[11px] font-medium inline-flex items-center gap-1 hover:bg-[var(--surface-hover)]"
                title="Fit entire tree"
              >
                <Maximize2 className="h-3 w-3" /> Fit
              </button>
            </div>
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto p-4" style={{ background: 'var(--bg)' }}>
            {renderOutlineNode(activeRoot, 0, activeRoot, new Set(), null)}
          </div>
        )}

        {/* Floating Node Quick Popup (opens when clicking any node card/row) */}
        {focusedSym && (
          <div
            data-tree-interactive
            className="cm-pop absolute right-4 top-14 z-30 w-80 max-w-[calc(100%-2rem)] rounded-xl overflow-hidden"
          >
            <div
              className="flex items-start justify-between gap-2 px-4 py-3"
              style={{
                borderBottom: '1px solid var(--border)',
                borderLeft: `3px solid ${priorityAccentColor(focusedSym.meta.priority.value)}`,
              }}
            >
              <div className="min-w-0">
                <div className="font-mono-code text-xs font-semibold break-words" style={{ color: 'var(--text)' }}>
                  {focusedSym.qualname}
                </div>
                <button
                  type="button"
                  onClick={() => onPreviewFile(focusedSym.file_path)}
                  className="mt-0.5 font-mono-code text-[10px] hover:underline text-left"
                  style={{ color: 'var(--accent)' }}
                >
                  {focusedSym.file_path}:{focusedSym.line}–{focusedSym.end_line}
                </button>
              </div>
              <button
                type="button"
                onClick={() => onFocusChange(null)}
                className="rounded p-0.5 hover:bg-[var(--surface-hover)]"
                style={{ color: 'var(--text-muted)' }}
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="p-4 space-y-3">
              {/* Params & Return */}
              {(() => {
                const p = parseSignature(focusedSym.signature);
                return (
                  <div
                    className="rounded-md px-2.5 py-2 font-mono-code text-[10px] space-y-1"
                    style={{ background: 'var(--surface-sunk)', border: '1px solid var(--border)' }}
                  >
                    <div className="break-words" style={{ color: 'var(--text-secondary)' }}>
                      <span style={{ color: 'var(--text-muted)' }}>in: </span>
                      {p.params.length ? p.params.map((x) => x.raw).join(', ') : '(none)'}
                    </div>
                    <div className="break-words" style={{ color: 'var(--teal)' }}>
                      <span style={{ color: 'var(--text-muted)' }}>out: </span>
                      {p.returnType || 'untyped'}
                    </div>
                  </div>
                );
              })()}

              {/* Docstring */}
              <p className="text-xs leading-relaxed line-clamp-4" style={{ color: 'var(--text-secondary)' }}>
                {focusedSym.docstring || (
                  <span className="italic" style={{ color: 'var(--text-muted)' }}>Missing docstring.</span>
                )}
              </p>

              {/* Clickable Meta Pills */}
              <div className="flex flex-wrap gap-1.5">
                <PriorityBadge
                  level={focusedSym.meta.priority.value}
                  active={query.minPriority === focusedSym.meta.priority.value}
                  onClick={() => applyPriorityFilter(focusedSym.meta.priority.value)}
                />
                <RoleBadge
                  role={focusedSym.meta.role.value}
                  active={query.role === focusedSym.meta.role.value}
                  onClick={() => toggleRoleFilter(focusedSym.meta.role.value)}
                />
                <LayerBadge
                  layer={focusedSym.meta.layer.value}
                  active={query.layer === focusedSym.meta.layer.value}
                  onClick={() => toggleLayerFilter(focusedSym.meta.layer.value)}
                />
                {focusedSym.meta.tags.value.map((t) => (
                  <TagPill
                    key={t}
                    tag={t}
                    active={query.tag.toLowerCase() === t.toLowerCase()}
                    onClick={() => toggleTagFilter(t)}
                  />
                ))}
              </div>

              {/* Meta Provenance Micro-summary */}
              <div className="flex flex-wrap gap-x-2 gap-y-0.5 font-mono-code text-[10px]" style={{ color: 'var(--text-muted)' }}>
                <span className="whitespace-nowrap">
                  priority: <strong style={{ color: 'var(--text-secondary)' }}>{focusedSym.meta.priority.source}</strong>
                </span>
                <span className="whitespace-nowrap">
                  role: <strong style={{ color: 'var(--text-secondary)' }}>{focusedSym.meta.role.source}</strong>
                </span>
                <span className="whitespace-nowrap">
                  layer: <strong style={{ color: 'var(--text-secondary)' }}>{focusedSym.meta.layer.source}</strong>
                </span>
              </div>

              {/* Actions */}
              <div className="flex flex-wrap items-center gap-2 pt-2" style={{ borderTop: '1px solid var(--border)' }}>
                <button
                  type="button"
                  onClick={() => onOpenDefinition(focusedSym.id)}
                  className="cm-btn-accent flex-1 inline-flex items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs"
                >
                  <Code2 className="h-3.5 w-3.5" />
                  View Definition
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onSelectRoot(focusedSym.id);
                    onFocusChange(null);
                  }}
                  className="cm-btn inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs"
                  title="Trace from this symbol"
                >
                  <Crosshair className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => copyNodeLink(focusedSym.id)}
                  className="cm-btn inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs"
                  title="Copy shareable URL"
                >
                  {copiedKey === focusedSym.id ? (
                    <Check className="h-3.5 w-3.5" style={{ color: 'var(--teal)' }} />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
