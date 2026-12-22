import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Info, X } from 'lucide-react';
import type { ResolvedMeta } from '../types';
import { SourceBadge } from './badges';

interface MetaInfoPopoverProps {
  title: string;
  subtitle?: string;
  meta: ResolvedMeta;
  hasDocstring: boolean;
  hasMeta: boolean;
  metaLocation: string | null;
  metaErrors?: string[];
  signature?: string;
  linesLabel?: string;
}

export function MetaInfoPopover({
  title,
  subtitle,
  meta,
  hasDocstring,
  hasMeta,
  metaLocation,
  metaErrors = [],
  signature,
  linesLabel,
}: MetaInfoPopoverProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function onDocClick(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false);
    }
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const rows: { key: string; value: string; source: 'explicit' | 'rule' | 'default' }[] = [
    { key: 'priority', value: String(meta.priority.value), source: meta.priority.source },
    { key: 'role', value: String(meta.role.value), source: meta.role.source },
    { key: 'layer', value: String(meta.layer.value), source: meta.layer.source },
    {
      key: 'tags',
      value: meta.tags.value.length ? meta.tags.value.join(', ') : '(none)',
      source: meta.tags.source,
    },
    { key: 'skip_children', value: String(meta.skip_children.value), source: meta.skip_children.source },
  ];
  if (meta.owner) rows.push({ key: 'owner', value: String(meta.owner.value), source: meta.owner.source });
  if (meta.notes) rows.push({ key: 'notes', value: String(meta.notes.value), source: meta.notes.source });

  return (
    <div className="relative inline-flex" ref={containerRef}>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        className={`inline-flex h-5 w-5 items-center justify-center rounded-full border transition ${
          metaErrors.length
            ? 'border-amber-500/50 bg-amber-500/15 text-amber-300 hover:bg-amber-500/25'
            : hasMeta
              ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20'
              : 'border-zinc-700 bg-zinc-800/80 text-zinc-400 hover:border-zinc-500 hover:text-zinc-200'
        }`}
        title="Inspect metadata parameters & provenance"
      >
        <Info className="h-3 w-3" />
      </button>

      {open && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="fixed sm:absolute right-4 sm:right-0 top-auto sm:top-6 z-50 w-80 max-w-[90vw] rounded-lg border border-zinc-700 bg-zinc-900 p-3.5 shadow-2xl shadow-black/60 text-left"
        >
          <div className="flex items-start justify-between gap-2 border-b border-zinc-800 pb-2">
            <div className="min-w-0">
              <div className="truncate font-mono-code text-xs font-semibold text-zinc-100">{title}</div>
              {(subtitle || linesLabel) && (
                <div className="mt-0.5 truncate font-mono-code text-[10px] text-zinc-400">
                  {subtitle}
                  {subtitle && linesLabel ? ' · ' : ''}
                  {linesLabel}
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="rounded p-0.5 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          {signature && (
            <div className="mt-2 rounded bg-zinc-950/80 px-2 py-1.5 font-mono-code text-[10px] text-zinc-300 break-words border border-zinc-800/80">
              {signature}
            </div>
          )}

          <div className="mt-2.5 flex flex-wrap gap-1.5 text-[10px]">
            <span
              className={`rounded border px-1.5 py-0.5 font-mono-code ${
                hasDocstring
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                  : 'border-rose-500/30 bg-rose-500/10 text-rose-300'
              }`}
            >
              docstring: {hasDocstring ? 'present' : 'missing'}
            </span>
            <span
              className={`rounded border px-1.5 py-0.5 font-mono-code ${
                hasMeta
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                  : 'border-zinc-700 bg-zinc-800 text-zinc-400'
              }`}
            >
              @meta: {hasMeta ? metaLocation || 'present' : 'none (using defaults)'}
            </span>
          </div>

          <div className="mt-3 space-y-1.5">
            <div className="text-[10px] font-medium uppercase tracking-wider text-zinc-500">
              Resolved Parameters &amp; Source
            </div>
            {rows.map((r) => (
              <div
                key={r.key}
                className="flex items-start justify-between gap-2 rounded bg-zinc-950/60 px-2 py-1 border border-zinc-800/60"
              >
                <div className="min-w-0 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                  <span className="font-mono-code text-[10px] text-zinc-500 shrink-0">{r.key}</span>
                  <span className="font-mono-code text-[11px] text-zinc-200 break-words">{r.value}</span>
                </div>
                <div className="shrink-0 mt-0.5">
                  <SourceBadge source={r.source} />
                </div>
              </div>
            ))}
          </div>

          {metaErrors.length > 0 && (
            <div className="mt-3 rounded border border-amber-500/30 bg-amber-500/10 p-2 text-[11px] text-amber-200">
              <div className="flex items-center gap-1 font-medium text-amber-300">
                <AlertTriangle className="h-3 w-3" /> Malformed @meta
              </div>
              <ul className="mt-1 list-disc pl-4 space-y-0.5 text-[10px]">
                {metaErrors.map((err, i) => (
                  <li key={i}>{err}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
