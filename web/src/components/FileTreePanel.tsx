import { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, FileCode2, Folder, FolderOpen, Search } from 'lucide-react';
import type { FileTreeNode } from '../types';

interface FileTreePanelProps {
  root: FileTreeNode;
  selectedPath: string | null;
  selectedType: 'file' | 'folder';
  onSelectFile: (path: string) => void;
  onSelectFolder: (node: FileTreeNode) => void;
}

function collectDefaultExpanded(node: FileTreeNode, depth = 0): Set<string> {
  const out = new Set<string>();
  if (node.type === 'folder' && depth <= 2) {
    out.add(node.path);
    for (const c of node.children ?? []) {
      if (c.type === 'folder') {
        for (const p of collectDefaultExpanded(c, depth + 1)) out.add(p);
      }
    }
  }
  return out;
}

function filterTree(node: FileTreeNode, q: string): FileTreeNode | null {
  if (!q) return node;
  if (node.type === 'file') {
    return node.path.toLowerCase().includes(q) || node.name.toLowerCase().includes(q) ? node : null;
  }
  const filteredChildren = (node.children ?? [])
    .map((c) => filterTree(c, q))
    .filter((c): c is FileTreeNode => c !== null);
  if (filteredChildren.length > 0 || node.name.toLowerCase().includes(q)) {
    return { ...node, children: filteredChildren };
  }
  return null;
}

function CoverageDot({ hasDoc, hasMeta }: { hasDoc?: boolean; hasMeta?: boolean }) {
  if (hasDoc && hasMeta) {
    return <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400" title="Module docstring + @meta" />;
  }
  if (hasDoc) {
    return <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-400" title="Docstring only (missing @meta)" />;
  }
  return <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-rose-400" title="Missing module docstring" />;
}

export function FileTreePanel({
  root,
  selectedPath,
  selectedType,
  onSelectFile,
  onSelectFolder,
}: FileTreePanelProps) {
  const [search, setSearch] = useState('');
  const [expanded, setExpanded] = useState<Set<string>>(() => collectDefaultExpanded(root));

  const visibleRoot = useMemo(() => filterTree(root, search.trim().toLowerCase()), [root, search]);

  function toggleFolder(path: string) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  }

  function renderNode(node: FileTreeNode, depth: number) {
    if (node.type === 'folder') {
      const isRoot = node.path === '';
      const isOpen = isRoot || search.trim().length > 0 || expanded.has(node.path);
      const isSelected = selectedType === 'folder' && selectedPath === node.path;

      return (
        <div key={node.path || 'root'}>
          {!isRoot && (
            <button
              type="button"
              onClick={() => {
                toggleFolder(node.path);
                onSelectFolder(node);
              }}
              style={{ paddingLeft: `${depth * 12 + 8}px` }}
              className={`group flex w-full items-center gap-1.5 rounded px-2 py-1 text-left text-xs transition ${
                isSelected ? 'bg-indigo-500/20 text-indigo-200' : 'text-zinc-300 hover:bg-zinc-800/70'
              }`}
            >
              {isOpen ? (
                <ChevronDown className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
              )}
              {isOpen ? (
                <FolderOpen className="h-3.5 w-3.5 shrink-0 text-indigo-400" />
              ) : (
                <Folder className="h-3.5 w-3.5 shrink-0 text-indigo-400/80" />
              )}
              <span className="truncate font-mono-code">{node.name}</span>
              <span className="ml-auto shrink-0 font-mono-code text-[10px] text-zinc-500">
                {node.file_count}
              </span>
            </button>
          )}
          {isOpen && (node.children ?? []).map((child) => renderNode(child, isRoot ? 0 : depth + 1))}
        </div>
      );
    }

    const isSelected = selectedType === 'file' && selectedPath === node.path;
    return (
      <button
        key={node.path}
        type="button"
        onClick={() => onSelectFile(node.path)}
        style={{ paddingLeft: `${depth * 12 + 24}px` }}
        className={`flex w-full items-center gap-1.5 rounded px-2 py-1 text-left text-xs transition ${
          isSelected
            ? 'bg-indigo-500/20 text-indigo-100 ring-1 ring-inset ring-indigo-500/30'
            : 'text-zinc-400 hover:bg-zinc-800/70 hover:text-zinc-200'
        }`}
      >
        <FileCode2 className="h-3.5 w-3.5 shrink-0 text-sky-400/80" />
        <span className="truncate font-mono-code">{node.name}</span>
        <span className="ml-auto flex items-center gap-1.5 shrink-0">
          <span className="font-mono-code text-[10px] text-zinc-600">{node.symbols_count}</span>
          <CoverageDot hasDoc={node.has_docstring} hasMeta={node.has_meta} />
        </span>
      </button>
    );
  }

  return (
    <aside className="flex h-full flex-col border-r border-zinc-800 bg-zinc-950/80">
      <div className="border-b border-zinc-800 p-2.5">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-zinc-500" />
          <input
            id="file-tree-search"
            name="fileTreeSearch"
            aria-label="Filter files or folders"
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter files or folders..."
            className="w-full rounded-md border border-zinc-800 bg-zinc-900 py-1.5 pl-8 pr-2 text-xs text-zinc-200 placeholder-zinc-500 focus:border-indigo-500/60 focus:outline-none"
          />
        </div>
        <div className="mt-2 flex items-center justify-between text-[10px] text-zinc-500 px-0.5">
          <span>
            {root.file_count ?? 0} files · {root.symbols_count} symbols
          </span>
          <span className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" /> full
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-1.5 w-1.5 rounded-full bg-amber-400" /> doc
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-1.5 w-1.5 rounded-full bg-rose-400" /> none
            </span>
          </span>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-1.5 space-y-0.5">
        {visibleRoot ? (
          renderNode(visibleRoot, 0)
        ) : (
          <div className="px-3 py-6 text-center text-xs text-zinc-500">No files match "{search}".</div>
        )}
      </div>
    </aside>
  );
}
