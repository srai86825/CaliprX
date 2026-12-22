import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, History, Pencil, X } from 'lucide-react';
import { renameVersion } from '../api';
import type { VersionSummary } from '../types';

interface VersionPickerProps {
  versions: VersionSummary[];
  activeId: string | null;
  latestId: string | null;
  onSelect: (id: string) => void;
  onRenamed: (updated: VersionSummary) => void;
}

export function VersionPicker({ versions, activeId, latestId, onSelect, onRenamed }: VersionPickerProps) {
  const [open, setOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState('');
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function onClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
        setEditingId(null);
      }
    }
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, [open]);

  const active = versions.find((v) => v.id === activeId) ?? versions[0];

  async function saveRename(id: string) {
    const trimmed = draftName.trim();
    if (!trimmed) return;
    const updated = await renameVersion(id, trimmed);
    onRenamed(updated);
    setEditingId(null);
  }

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex items-center gap-2 rounded-md border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-200 hover:border-zinc-500 max-w-xs"
      >
        <History className="h-3.5 w-3.5 shrink-0 text-indigo-400" />
        <span className="truncate">{active ? active.name : 'No snapshots'}</span>
        {active && active.id === latestId && (
          <span className="shrink-0 rounded bg-emerald-500/15 px-1 py-0.5 font-mono-code text-[9px] text-emerald-300">
            latest
          </span>
        )}
        <ChevronDown className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
      </button>

      {open && (
        <div className="absolute right-0 top-9 z-50 w-96 max-w-[90vw] rounded-xl border border-zinc-700 bg-zinc-900 p-2 shadow-2xl shadow-black/60">
          <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
            Scan Snapshots ({versions.length})
          </div>
          <div className="mt-1 max-h-80 overflow-y-auto space-y-1">
            {versions.map((v) => {
              const isActive = v.id === activeId;
              const isEditing = editingId === v.id;
              return (
                <div
                  key={v.id}
                  onClick={() => {
                    if (!isEditing) {
                      onSelect(v.id);
                      setOpen(false);
                    }
                  }}
                  className={`rounded-lg border p-2.5 transition ${
                    isActive
                      ? 'border-indigo-500/40 bg-indigo-500/15'
                      : 'border-transparent hover:border-zinc-800 hover:bg-zinc-800/60 cursor-pointer'
                  }`}
                >
                  {isEditing ? (
                    <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                      <input
                        autoFocus
                        type="text"
                        value={draftName}
                        onChange={(e) => setDraftName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') saveRename(v.id);
                          if (e.key === 'Escape') setEditingId(null);
                        }}
                        className="flex-1 rounded border border-indigo-500 bg-zinc-950 px-2 py-1 text-xs text-zinc-100 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => saveRename(v.id)}
                        className="rounded bg-emerald-600/80 p-1 text-white hover:bg-emerald-500"
                      >
                        <Check className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="rounded bg-zinc-700 p-1 text-zinc-300 hover:bg-zinc-600"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-xs font-medium text-zinc-100">{v.name}</span>
                          {v.id === latestId && (
                            <span className="shrink-0 rounded bg-emerald-500/15 px-1 py-0.5 font-mono-code text-[9px] text-emerald-300">
                              latest
                            </span>
                          )}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-2 font-mono-code text-[10px] text-zinc-500">
                          <span>{v.profile}</span>
                          <span>·</span>
                          <span>{new Date(v.created_at).toLocaleString()}</span>
                          {v.git_commit && (
                            <>
                              <span>·</span>
                              <span>{v.git_commit}</span>
                            </>
                          )}
                        </div>
                        <div className="mt-0.5 font-mono-code text-[10px] text-zinc-400">
                          {v.stats.files} files · {v.stats.symbols} syms · doc {v.coverage.symbol_doc_coverage_pct}% · @meta {v.coverage.symbol_meta_coverage_pct}%
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setEditingId(v.id);
                          setDraftName(v.name);
                        }}
                        className="shrink-0 rounded p-1 text-zinc-500 hover:bg-zinc-700 hover:text-zinc-200"
                        title="Rename snapshot"
                      >
                        <Pencil className="h-3 w-3" />
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
