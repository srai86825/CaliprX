import type { MetaSource, PriorityLevel } from '../types';

const PRIORITY_STYLES: Record<PriorityLevel, string> = {
  critical: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
  high: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  normal: 'bg-sky-500/15 text-sky-300 border-sky-500/25',
  low: 'bg-zinc-500/15 text-zinc-400 border-zinc-600/30',
  noise: 'bg-zinc-800/70 text-zinc-500 border-zinc-700/40',
};

const SOURCE_STYLES: Record<MetaSource, string> = {
  explicit: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  rule: 'bg-violet-500/15 text-violet-300 border-violet-500/30',
  default: 'bg-zinc-700/40 text-zinc-400 border-zinc-600/40',
};

export function PriorityBadge({ level, compact = false }: { level: PriorityLevel; compact?: boolean }) {
  return (
    <span
      className={`inline-flex items-center rounded border font-mono-code uppercase tracking-wider ${
        compact ? 'px-1.5 py-0.5 text-[10px]' : 'px-2 py-0.5 text-[10px]'
      } ${PRIORITY_STYLES[level] ?? PRIORITY_STYLES.normal}`}
    >
      {level}
    </span>
  );
}

export function SourceBadge({ source }: { source: MetaSource }) {
  return (
    <span
      className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[10px] font-mono-code uppercase tracking-wider ${SOURCE_STYLES[source]}`}
      title={
        source === 'explicit'
          ? 'Explicitly defined in source code @meta'
          : source === 'rule'
            ? 'Inferred from config.json rule or decorator'
            : 'Default fallback (not explicitly annotated)'
      }
    >
      {source}
    </span>
  );
}

export function RoleBadge({ role }: { role: string }) {
  return (
    <span className="inline-flex items-center rounded border border-zinc-700/70 bg-zinc-800/80 px-1.5 py-0.5 text-[10px] font-mono-code text-zinc-300">
      {role}
    </span>
  );
}

export function LayerBadge({ layer }: { layer: string }) {
  return (
    <span className="inline-flex items-center rounded border border-indigo-500/25 bg-indigo-500/10 px-1.5 py-0.5 text-[10px] font-mono-code text-indigo-300">
      {layer}
    </span>
  );
}
