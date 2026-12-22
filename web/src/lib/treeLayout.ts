import type { CallEdge, GraphData } from '../types';
import {
  countUniqueEdges,
  isQueryRelaxed,
  matchesQuery,
  type AdjacencyIndex,
  type CallTreeQuery,
} from './filterGraph';

export interface LayoutNode {
  key: string;
  symId: string;
  isExternal: boolean;
  isCycle: boolean;
  isPassThrough: boolean;
  deepMatches: number;
  depth: number;
  x: number; // left edge
  y: number; // top edge
  width: number;
  height: number;
  parentKey: string | null;
  edgeFromParent: CallEdge | null;
  totalChildren: number;
  visibleChildren: number;
  skippedChildren: number;
  isExpanded: boolean;
}

export interface LayoutEdge {
  id: string;
  fromKey: string;
  toKey: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  awaited: boolean;
  inLoop: boolean;
  isCycle: boolean;
  isPassThrough: boolean;
}

export interface TreeLayoutResult {
  nodes: LayoutNode[];
  edges: LayoutEdge[];
  width: number;
  height: number;
}

export const NODE_W = 264;
export const NODE_H = 104;
export const EXT_NODE_H = 54;
const H_GAP = 28;
const V_GAP = 72;

interface TempTree {
  node: LayoutNode;
  children: TempTree[];
  subtreeWidth: number;
}

/**
 * Deterministic top-down tidy N-ary tree layout (no overlaps, centered parents).
 */
export function computeNaryTreeLayout(
  rootId: string,
  graph: GraphData,
  adj: AdjacencyIndex,
  query: CallTreeQuery,
  descendantMatchCounts: Map<string, number>,
  expandedKeys: Set<string>,
  revealedSkippedKeys: Set<string>,
): TreeLayoutResult {
  const relaxed = isQueryRelaxed(query);

  function build(
    symId: string,
    depth: number,
    key: string,
    parentKey: string | null,
    edgeFromParent: CallEdge | null,
    ancestors: Set<string>,
  ): TempTree | null {
    const isExternal = symId.startsWith('ext::');
    if (isExternal) {
      return {
        node: {
          key,
          symId,
          isExternal: true,
          isCycle: false,
          isPassThrough: false,
          deepMatches: 0,
          depth,
          x: 0,
          y: depth * (NODE_H + V_GAP),
          width: NODE_W,
          height: EXT_NODE_H,
          parentKey,
          edgeFromParent,
          totalChildren: 0,
          visibleChildren: 0,
          skippedChildren: 0,
          isExpanded: false,
        },
        children: [],
        subtreeWidth: NODE_W,
      };
    }

    const sym = graph.symbols[symId];
    if (!sym) return null;

    const isCycle = edgeFromParent !== null && ancestors.has(symId);
    const directMatch = relaxed || matchesQuery(sym, query);
    const deepMatches = descendantMatchCounts.get(symId) ?? 0;
    const isPassThrough = !directMatch && deepMatches > 0;

    const rawOut = countUniqueEdges(adj.outgoing.get(symId) ?? [], query.showExternal);
    const revealAll = revealedSkippedKeys.has(key);

    const eligibleEdges: CallEdge[] = [];
    let skippedCount = 0;
    for (const edge of rawOut) {
      if (edge.to.startsWith('ext::')) {
        if (query.showExternal) eligibleEdges.push(edge);
        continue;
      }
      const childSym = graph.symbols[edge.to];
      if (!childSym) continue;
      if (relaxed || revealAll || matchesQuery(childSym, query) || (descendantMatchCounts.get(edge.to) ?? 0) > 0) {
        eligibleEdges.push(edge);
      } else {
        skippedCount += 1;
      }
    }

    const isExpanded = !isCycle && depth < query.maxDepth && expandedKeys.has(key);
    const childTrees: TempTree[] = [];
    if (isExpanded) {
      const nextAnc = new Set(ancestors);
      nextAnc.add(symId);
      for (const edge of eligibleEdges) {
        const ct = build(edge.to, depth + 1, `${key}>${edge.to}`, key, edge, nextAnc);
        if (ct) childTrees.push(ct);
      }
    }

    const childrenTotalWidth =
      childTrees.length > 0
        ? childTrees.reduce((acc, c) => acc + c.subtreeWidth, 0) + H_GAP * (childTrees.length - 1)
        : 0;
    const subtreeWidth = Math.max(NODE_W, childrenTotalWidth);

    return {
      node: {
        key,
        symId,
        isExternal: false,
        isCycle,
        isPassThrough,
        deepMatches,
        depth,
        x: 0,
        y: depth * (NODE_H + V_GAP),
        width: NODE_W,
        height: NODE_H,
        parentKey,
        edgeFromParent,
        totalChildren: rawOut.length,
        visibleChildren: eligibleEdges.length,
        skippedChildren: skippedCount,
        isExpanded,
      },
      children: childTrees,
      subtreeWidth,
    };
  }

  const rootTree = build(rootId, 0, rootId, null, null, new Set());
  if (!rootTree) return { nodes: [], edges: [], width: 0, height: 0 };

  const nodes: LayoutNode[] = [];
  const edges: LayoutEdge[] = [];
  let maxX = 0;
  let maxY = 0;

  function place(tree: TempTree, leftX: number) {
    const nodeCenter = leftX + tree.subtreeWidth / 2;
    tree.node.x = nodeCenter - tree.node.width / 2;
    nodes.push(tree.node);
    maxX = Math.max(maxX, tree.node.x + tree.node.width);
    maxY = Math.max(maxY, tree.node.y + tree.node.height);

    if (tree.children.length === 0) return;
    const childrenSpan =
      tree.children.reduce((acc, c) => acc + c.subtreeWidth, 0) + H_GAP * (tree.children.length - 1);
    let cursor = nodeCenter - childrenSpan / 2;
    for (const child of tree.children) {
      place(child, cursor);
      edges.push({
        id: `${tree.node.key}->${child.node.key}`,
        fromKey: tree.node.key,
        toKey: child.node.key,
        x1: tree.node.x + tree.node.width / 2,
        y1: tree.node.y + tree.node.height,
        x2: child.node.x + child.node.width / 2,
        y2: child.node.y,
        awaited: Boolean(child.node.edgeFromParent?.awaited),
        inLoop: Boolean(child.node.edgeFromParent?.in_loop),
        isCycle: child.node.isCycle,
        isPassThrough: child.node.isPassThrough,
      });
      cursor += child.subtreeWidth + H_GAP;
    }
  }

  const PAD = 60;
  place(rootTree, PAD);
  return {
    nodes,
    edges,
    width: maxX + PAD,
    height: maxY + PAD,
  };
}
