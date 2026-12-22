import { PRIORITY_RANK, type CallEdge, type GraphData, type PriorityLevel, type SymbolRecord } from '../types';

export interface CallTreeQuery {
  minPriority: PriorityLevel;
  search: string;
  role: string;
  layer: string;
  tag: string;
  showExternal: boolean;
  maxDepth: number;
}

export interface AdjacencyIndex {
  outgoing: Map<string, CallEdge[]>;
  incoming: Map<string, CallEdge[]>;
}

export function buildAdjacencyIndex(graph: GraphData): AdjacencyIndex {
  const outgoing = new Map<string, CallEdge[]>();
  const incoming = new Map<string, CallEdge[]>();

  for (const edge of graph.edges) {
    let outList = outgoing.get(edge.from);
    if (!outList) {
      outList = [];
      outgoing.set(edge.from, outList);
    }
    outList.push(edge);

    let inList = incoming.get(edge.to);
    if (!inList) {
      inList = [];
      incoming.set(edge.to, inList);
    }
    inList.push(edge);
  }

  for (const list of outgoing.values()) {
    list.sort((a, b) => a.line - b.line);
  }
  for (const list of incoming.values()) {
    list.sort((a, b) => a.line - b.line);
  }
  return { outgoing, incoming };
}

export function matchesQuery(sym: SymbolRecord | undefined, query: CallTreeQuery): boolean {
  if (!sym) return false;
  const minRank = PRIORITY_RANK[query.minPriority] ?? 1;
  const symRank = PRIORITY_RANK[sym.meta.priority.value] ?? 3;
  if (symRank < minRank) return false;

  if (query.role !== 'all' && sym.meta.role.value !== query.role) return false;
  if (query.layer !== 'all' && sym.meta.layer.value !== query.layer) return false;
  if (query.tag.trim()) {
    const t = query.tag.trim().toLowerCase();
    const hasTag = sym.meta.tags.value.some((x) => x.toLowerCase().includes(t));
    if (!hasTag) return false;
  }
  if (query.search.trim()) {
    const q = query.search.trim().toLowerCase();
    const haystack = `${sym.qualname} ${sym.file_path} ${sym.docstring} ${sym.meta.tags.value.join(' ')}`.toLowerCase();
    if (!haystack.includes(q)) return false;
  }
  return true;
}

export function isQueryRelaxed(query: CallTreeQuery): boolean {
  return (
    query.minPriority === 'noise' &&
    !query.search.trim() &&
    query.role === 'all' &&
    query.layer === 'all' &&
    !query.tag.trim()
  );
}

/**
 * Memoized recursive reachability check implementing ancestor pass-through:
 * Returns how many distinct descendant calls match the active query.
 * If > 0, a low-priority intermediate node MUST remain visible (muted) so
 * matching deeper calls are never silently hidden.
 */
export function computeDescendantMatchCounts(
  rootId: string,
  graph: GraphData,
  adj: AdjacencyIndex,
  query: CallTreeQuery,
): Map<string, number> {
  const counts = new Map<string, number>();
  const visiting = new Set<string>();

  function dfs(nodeId: string, depth: number): number {
    if (counts.has(nodeId)) return counts.get(nodeId)!;
    if (depth >= query.maxDepth || visiting.has(nodeId)) return 0;

    visiting.add(nodeId);
    const outEdges = adj.outgoing.get(nodeId) ?? [];
    const seenTargets = new Set<string>();
    let total = 0;

    for (const edge of outEdges) {
      if (seenTargets.has(edge.to)) continue;
      seenTargets.add(edge.to);
      if (edge.to.startsWith('ext::')) continue;
      const targetSym = graph.symbols[edge.to];
      if (!targetSym) continue;

      const directMatch = matchesQuery(targetSym, query) ? 1 : 0;
      const deepMatch = dfs(edge.to, depth + 1);
      total += directMatch + deepMatch;
    }

    visiting.delete(nodeId);
    counts.set(nodeId, total);
    return total;
  }

  dfs(rootId, 0);
  return counts;
}

export function countUniqueEdges(edges: CallEdge[], showExternal: boolean): CallEdge[] {
  const seen = new Set<string>();
  const result: CallEdge[] = [];
  for (const e of edges) {
    if (!showExternal && e.to.startsWith('ext::')) continue;
    const key = e.to;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(e);
  }
  return result;
}
