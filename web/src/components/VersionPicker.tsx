import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, History, Pencil, X } from 'lucide-react';
import { renameVersion } from '../api';
import type { VersionSummary } from '../types';

interface VersionPickerProps {
  versions: VersionSummary[];
  activeUuid: string | null;
  latestUuid: string | null;
  onSelect: (uuid: string) => void;
  onRenamed: (updated: VersionSummary) => void;
}

export function VersionPicker({ versions, activeUuid, latestUuid, onSelect, onRenamed }: VersionPickerProps) {
  const [open, setOpen] = useState(false);
  const [editingUuid, setEditingUuid] = useState<string | null>(null);
  const [draftName, setDraftName] = useState('');
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function onClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
        setEditingUuid(null);
      }
    }
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, [open]);

  const active = versions.find((v) => v.uuid === activeUuid || v.id === activeUuid) ?? versions[0];

  async function saveRename(refKey: string) {
    const trimmed = draftName.trim();
    if (!trimmed) return;
    const updated = await renameVersion(refKey, trimmed);
    onRenamed(updated);
    setEditingUuid(null);
  }

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="cm-btn flex items-center gap-2 rounded-md px-2.5 py-1.5 text-xs max-w-[200px]"
      >
        <History className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent)' }} />
        <span className="truncate font-medium" style={{ color: 'var(--text)' }}>
          {active ? active.name : 'No snapshots'}
        </span>
        {active && (active.uuid === latestUuid || active.id === latestUuid) && (
          <span
            className="shrink-0 rounded px-1 py-0.5 font-mono-code text-[9px] font-medium uppercase"
            style={{ background: 'var(--teal-soft)', color: 'var(--teal)' }}
          >
            latest
          </span>
        )}
        <ChevronDown className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
      </button>

      {open && (
        <div className="cm-pop absolute left-0 top-10 z-50 w-96 max-w-[calc(100vw-2rem)] rounded-xl p-2">
          <div
            className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider"
            style={{ color: 'var(--text-muted)' }}
          >
            Scan Snapshots ({versions.length})
          </div>
          <div className="mt-1 max-h-80 overflow-y-auto space-y-1">
            {versions.map((v) => {
              const refKey = v.uuid || v.id;
              const isActive = refKey === activeUuid || v.id === activeUuid;
              const isEditing = editingUuid === refKey;
              return (
                <div
                  key={refKey}
                  onClick={() => {
                    if (!isEditing) {
                      onSelect(refKey);
                      setOpen(false);
                    }
                  }}
                  style={
                    isActive
                      ? { background: 'var(--accent-soft)', borderColor: 'var(--accent-border)' }
                      : { borderColor: 'transparent' }
                  }
                  className="rounded-lg border p-2.5 transition cursor-pointer hover:bg-[var(--surface-hover)]"
                >
                  {isEditing ? (
                    <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                      <input
                        autoFocus
                        type="text"
                        value={draftName}
                        onChange={(e) => setDraftName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') saveRename(refKey);
                          if (e.key === 'Escape') setEditingUuid(null);
                        }}
                        className="cm-input flex-1 rounded px-2 py-1 text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => saveRename(refKey)}
                        className="cm-btn-accent rounded p-1"
                      >
                        <Check className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingUuid(null)}
                        className="cm-btn rounded p-1"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-xs font-medium" style={{ color: 'var(--text)' }}>
                            {v.name}
                          </span>
                          {(v.uuid === latestUuid || v.id === latestUuid) && (
                            <span
                              className="shrink-0 rounded px-1 py-0.5 font-mono-code text-[9px] uppercase"
                              style={{ background: 'var(--teal-soft)', color: 'var(--teal)' }}
                            >
                              latest
                            </span>
                          )}
                        </div>
                        <div className="mt-1 font-mono-code text-[10px] truncate" style={{ color: 'var(--text-muted)' }}>
                          {v.uuid ? `${v.uuid.slice(0, 8)}… · ` : ''}
                          {v.profile} · {new Date(v.created_at).toLocaleString()}
                          {v.git_commit ? ` · ${v.git_commit}` : ''}
                        </div>
                        <div className="mt-0.5 font-mono-code text-[10px]" style={{ color: 'var(--text-secondary)' }}>
                          {v.stats.files} files · {v.stats.symbols} syms · doc {v.coverage.symbol_doc_coverage_pct}% · @meta {v.coverage.symbol_meta_coverage_pct}%
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setEditingUuid(refKey);
                          setDraftName(v.name);
                        }}
                        className="shrink-0 rounded p-1 hover:bg-[var(--surface-sunk)]"
                        style={{ color: 'var(--text-muted)' }}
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
