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
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) setOpen(false);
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
        style={
          metaErrors.length
            ? { background: 'var(--high-soft)', borderColor: 'var(--high-border)', color: 'var(--high)' }
            : hasMeta
              ? { background: 'var(--teal-soft)', borderColor: 'var(--teal-border)', color: 'var(--teal)' }
              : { background: 'var(--surface-sunk)', borderColor: 'var(--border)', color: 'var(--text-muted)' }
        }
        className="inline-flex h-5 w-5 items-center justify-center rounded-full border transition hover:opacity-80"
        title="Inspect metadata parameters & provenance"
      >
        <Info className="h-3 w-3" />
      </button>

      {open && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="cm-pop fixed sm:absolute right-4 sm:right-0 top-auto sm:top-6 z-50 w-80 max-w-[90vw] rounded-xl p-3.5 text-left"
        >
          <div
            className="flex items-start justify-between gap-2 pb-2"
            style={{ borderBottom: '1px solid var(--border)' }}
          >
            <div className="min-w-0">
              <div className="truncate font-mono-code text-xs font-semibold" style={{ color: 'var(--text)' }}>
                {title}
              </div>
              {(subtitle || linesLabel) && (
                <div className="mt-0.5 truncate font-mono-code text-[10px]" style={{ color: 'var(--text-muted)' }}>
                  {subtitle}
                  {subtitle && linesLabel ? ' · ' : ''}
                  {linesLabel}
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="rounded p-0.5 hover:bg-[var(--surface-hover)]"
              style={{ color: 'var(--text-muted)' }}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          {signature && (
            <div
              className="mt-2 rounded px-2 py-1.5 font-mono-code text-[10px] break-words"
              style={{ background: 'var(--surface-sunk)', border: '1px solid var(--border)', color: 'var(--text-secondary)' }}
            >
              {signature}
            </div>
          )}

          <div className="mt-2.5 flex flex-wrap gap-1.5 text-[10px]">
            <span
              className="rounded border px-1.5 py-0.5 font-mono-code"
              style={
                hasDocstring
                  ? { background: 'var(--teal-soft)', borderColor: 'var(--teal-border)', color: 'var(--teal)' }
                  : { background: 'var(--critical-soft)', borderColor: 'var(--critical-border)', color: 'var(--critical)' }
              }
            >
              docstring: {hasDocstring ? 'present' : 'missing'}
            </span>
            <span
              className="rounded border px-1.5 py-0.5 font-mono-code"
              style={
                hasMeta
                  ? { background: 'var(--teal-soft)', borderColor: 'var(--teal-border)', color: 'var(--teal)' }
                  : { background: 'var(--surface-sunk)', borderColor: 'var(--border)', color: 'var(--text-muted)' }
              }
            >
              @meta: {hasMeta ? metaLocation || 'present' : 'default'}
            </span>
          </div>

          <div className="mt-3 space-y-1.5">
            <div className="text-[10px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
              Parameters &amp; Provenance
            </div>
            {rows.map((r) => (
              <div
                key={r.key}
                className="flex items-start justify-between gap-2 rounded px-2 py-1"
                style={{ background: 'var(--surface-sunk)', border: '1px solid var(--border)' }}
              >
                <div className="min-w-0 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                  <span className="font-mono-code text-[10px] shrink-0" style={{ color: 'var(--text-muted)' }}>
                    {r.key}
                  </span>
                  <span className="font-mono-code text-[11px] break-words" style={{ color: 'var(--text)' }}>
                    {r.value}
                  </span>
                </div>
                <div className="shrink-0 mt-0.5">
                  <SourceBadge source={r.source} />
                </div>
              </div>
            ))}
          </div>

          {metaErrors.length > 0 && (
            <div
              className="mt-3 rounded p-2 text-[11px]"
              style={{ background: 'var(--high-soft)', border: '1px solid var(--high-border)', color: 'var(--high)' }}
            >
              <div className="flex items-center gap-1 font-medium">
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
