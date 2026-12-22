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
  x: number;
  y: number;
  width: number;
  height: number;
  parentKey: string | null;
  edgeFromParent: CallEdge | null;
  totalChildren: number;
  visibleChildren: number;
  skippedChildren: number;
  isExpanded: boolean;
  inGroupKey?: string | null;
}

export interface LayoutGroup {
  key: string;
  parentKey: string;
  label: string;
  cols: number;
  rows: number;
  x: number;
  y: number;
  width: number;
  height: number;
  count: number;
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
  isGroupTrunk?: boolean;
}

export interface TreeLayoutResult {
  nodes: LayoutNode[];
  groups: LayoutGroup[];
  edges: LayoutEdge[];
  width: number;
  height: number;
}

export const NODE_W = 264;
export const NODE_H = 104;
export const EXT_NODE_H = 54;
const H_GAP = 26;
const V_GAP = 68;
const GROUP_PAD = 18;
const GROUP_HEADER_H = 30;
const GROUP_THRESHOLD = 6; // Pack unexpanded siblings into a compact grid when >= 6

interface GridSpec {
  groupKey: string;
  cols: number;
  rows: number;
  width: number;
  height: number;
  items: TempTree[];
}

interface TempTree {
  node: LayoutNode;
  expandedChildren: TempTree[];
  leafGrid: GridSpec | null;
  directLeafChildren: TempTree[];
  subtreeWidth: number;
  subtreeHeight: number;
}

/**
 * Smart N-ary tree layout with automatic multi-row grid packing for wide fan-outs.
 * Prevents 20+ child calls from turning into an unreadable 7,000px horizontal strip.
 * Any child that IS expanded breaks out into its own dedicated subtree lane.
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
          y: 0,
          width: NODE_W,
          height: EXT_NODE_H,
          parentKey,
          edgeFromParent,
          totalChildren: 0,
          visibleChildren: 0,
          skippedChildren: 0,
          isExpanded: false,
        },
        expandedChildren: [],
        leafGrid: null,
        directLeafChildren: [],
        subtreeWidth: NODE_W,
        subtreeHeight: EXT_NODE_H,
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

    // Separate children that have their own expanded subtrees from compact leaf/collapsed cards
    const expandedChildren = childTrees.filter((c) => c.expandedChildren.length > 0 || c.leafGrid !== null || c.directLeafChildren.length > 0);
    const collapsedChildren = childTrees.filter((c) => !expandedChildren.includes(c));

    let leafGrid: GridSpec | null = null;
    let directLeafChildren: TempTree[] = collapsedChildren;

    if (collapsedChildren.length >= GROUP_THRESHOLD) {
      const count = collapsedChildren.length;
      const cols = count <= 8 ? 3 : count <= 16 ? 4 : 4;
      const rows = Math.ceil(count / cols);
      const cellH = Math.max(...collapsedChildren.map((c) => c.node.height));
      const gridW = cols * NODE_W + (cols - 1) * H_GAP + GROUP_PAD * 2;
      const gridH = rows * cellH + (rows - 1) * 24 + GROUP_PAD * 2 + GROUP_HEADER_H;
      leafGrid = {
        groupKey: `grp::${key}`,
        cols,
        rows,
        width: gridW,
        height: gridH,
        items: collapsedChildren,
      };
      directLeafChildren = [];
    }

    // Measure total bottom lane width (expanded subtrees + optional leafGrid + small directLeafChildren)
    const lanes: number[] = [];
    if (leafGrid) lanes.push(leafGrid.width);
    for (const ec of expandedChildren) lanes.push(ec.subtreeWidth);
    for (const dc of directLeafChildren) lanes.push(dc.subtreeWidth);

    const childrenSpan = lanes.length > 0 ? lanes.reduce((a, b) => a + b, 0) + H_GAP * (lanes.length - 1) : 0;
    const subtreeWidth = Math.max(NODE_W, childrenSpan);

    const laneHeights: number[] = [];
    if (leafGrid) laneHeights.push(leafGrid.height);
    for (const ec of expandedChildren) laneHeights.push(ec.subtreeHeight);
    for (const dc of directLeafChildren) laneHeights.push(dc.subtreeHeight);
    const maxLaneH = laneHeights.length > 0 ? Math.max(...laneHeights) : 0;
    const subtreeHeight = NODE_H + (maxLaneH > 0 ? V_GAP + maxLaneH : 0);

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
        y: 0,
        width: NODE_W,
        height: NODE_H,
        parentKey,
        edgeFromParent,
        totalChildren: rawOut.length,
        visibleChildren: eligibleEdges.length,
        skippedChildren: skippedCount,
        isExpanded,
      },
      expandedChildren,
      leafGrid,
      directLeafChildren,
      subtreeWidth,
      subtreeHeight,
    };
  }

  const rootTree = build(rootId, 0, rootId, null, null, new Set());
  if (!rootTree) return { nodes: [], groups: [], edges: [], width: 0, height: 0 };

  const nodes: LayoutNode[] = [];
  const groups: LayoutGroup[] = [];
  const edges: LayoutEdge[] = [];
  let maxX = 0;
  let maxY = 0;

  function place(tree: TempTree, leftX: number, topY: number) {
    const center = leftX + tree.subtreeWidth / 2;
    tree.node.x = center - tree.node.width / 2;
    tree.node.y = topY;
    nodes.push(tree.node);
    maxX = Math.max(maxX, tree.node.x + tree.node.width);
    maxY = Math.max(maxY, tree.node.y + tree.node.height);

    const lanes: ({ kind: 'grid'; grid: GridSpec } | { kind: 'tree'; tree: TempTree })[] = [];
    if (tree.leafGrid) lanes.push({ kind: 'grid', grid: tree.leafGrid });
    for (const ec of tree.expandedChildren) lanes.push({ kind: 'tree', tree: ec });
    for (const dc of tree.directLeafChildren) lanes.push({ kind: 'tree', tree: dc });

    if (lanes.length === 0) return;

    const totalLaneW =
      lanes.reduce((acc, l) => acc + (l.kind === 'grid' ? l.grid.width : l.tree.subtreeWidth), 0) +
      H_GAP * (lanes.length - 1);
    let cursorX = center - totalLaneW / 2;
    const childTopY = topY + tree.node.height + V_GAP;

    for (const lane of lanes) {
      if (lane.kind === 'grid') {
        const g = lane.grid;
        groups.push({
          key: g.groupKey,
          parentKey: tree.node.key,
          label: `${g.items.length} calls · ${g.cols}×${g.rows} grid`,
          cols: g.cols,
          rows: g.rows,
          x: cursorX,
          y: childTopY,
          width: g.width,
          height: g.height,
          count: g.items.length,
        });
        // Single clean trunk edge from parent into the top-center of the group container
        edges.push({
          id: `${tree.node.key}->${g.groupKey}`,
          fromKey: tree.node.key,
          toKey: g.groupKey,
          x1: tree.node.x + tree.node.width / 2,
          y1: tree.node.y + tree.node.height,
          x2: cursorX + g.width / 2,
          y2: childTopY,
          awaited: false,
          inLoop: false,
          isCycle: false,
          isPassThrough: false,
          isGroupTrunk: true,
        });
        const cellH = Math.max(...g.items.map((c) => c.node.height));
        g.items.forEach((item, idx) => {
          const col = idx % g.cols;
          const row = Math.floor(idx / g.cols);
          item.node.x = cursorX + GROUP_PAD + col * (NODE_W + H_GAP);
          item.node.y = childTopY + GROUP_HEADER_H + GROUP_PAD + row * (cellH + 24);
          item.node.inGroupKey = g.groupKey;
          nodes.push(item.node);
          maxX = Math.max(maxX, item.node.x + item.node.width);
          maxY = Math.max(maxY, item.node.y + item.node.height);
        });
        maxX = Math.max(maxX, cursorX + g.width);
        maxY = Math.max(maxY, childTopY + g.height);
        cursorX += g.width + H_GAP;
      } else {
        const ct = lane.tree;
        place(ct, cursorX, childTopY);
        edges.push({
          id: `${tree.node.key}->${ct.node.key}`,
          fromKey: tree.node.key,
          toKey: ct.node.key,
          x1: tree.node.x + tree.node.width / 2,
          y1: tree.node.y + tree.node.height,
          x2: ct.node.x + ct.node.width / 2,
          y2: ct.node.y,
          awaited: Boolean(ct.node.edgeFromParent?.awaited),
          inLoop: Boolean(ct.node.edgeFromParent?.in_loop),
          isCycle: ct.node.isCycle,
          isPassThrough: ct.node.isPassThrough,
        });
        cursorX += ct.subtreeWidth + H_GAP;
      }
    }
  }

  const PAD = 48;
  place(rootTree, PAD, PAD);
  return {
    nodes,
    groups,
    edges,
    width: maxX + PAD,
    height: maxY + PAD,
  };
}
