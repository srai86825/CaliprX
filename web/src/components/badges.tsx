import type { CSSProperties } from 'react';
import type { MetaSource, PriorityLevel } from '../types';

export function priorityAccentColor(level: PriorityLevel): string {
  switch (level) {
    case 'critical':
      return 'var(--critical)';
    case 'high':
      return 'var(--high)';
    case 'normal':
      return 'var(--sky)';
    case 'low':
      return 'var(--border-strong)';
    case 'noise':
    default:
      return 'var(--text-muted)';
  }
}

function priorityStyle(level: PriorityLevel): CSSProperties {
  if (level === 'critical') {
    return { background: 'var(--critical-soft)', color: 'var(--critical)', borderColor: 'var(--critical-border)' };
  }
  if (level === 'high') {
    return { background: 'var(--high-soft)', color: 'var(--high)', borderColor: 'var(--high-border)' };
  }
  if (level === 'normal') {
    return { background: 'var(--sky-soft)', color: 'var(--sky)', borderColor: 'var(--sky-border)' };
  }
  return { background: 'var(--surface-sunk)', color: 'var(--text-muted)', borderColor: 'var(--border)' };
}

function sourceStyle(source: MetaSource): CSSProperties {
  if (source === 'explicit') {
    return { background: 'var(--teal-soft)', color: 'var(--teal)', borderColor: 'var(--teal-border)' };
  }
  if (source === 'rule') {
    return { background: 'var(--accent-soft)', color: 'var(--accent)', borderColor: 'var(--accent-border)' };
  }
  return { background: 'var(--surface-sunk)', color: 'var(--text-muted)', borderColor: 'var(--border)' };
}

export function PriorityBadge({
  level,
  onClick,
  active,
}: {
  level: PriorityLevel;
  onClick?: () => void;
  active?: boolean;
}) {
  const base =
    'inline-flex items-center rounded border px-1.5 py-0.5 font-mono-code text-[10px] font-medium uppercase tracking-wider leading-none transition';
  if (onClick) {
    return (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onClick();
        }}
        style={{
          ...priorityStyle(level),
          outline: active ? '2px solid var(--accent)' : undefined,
        }}
        className={`${base} cursor-pointer hover:brightness-95`}
        title={`Filter minimum priority to ${level}`}
      >
        {level}
      </button>
    );
  }
  return (
    <span style={priorityStyle(level)} className={base}>
      {level}
    </span>
  );
}

export function SourceBadge({ source }: { source: MetaSource }) {
  return (
    <span
      style={sourceStyle(source)}
      className="inline-flex items-center rounded border px-1.5 py-0.5 font-mono-code text-[10px] font-medium uppercase tracking-wider leading-none"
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

export function RoleBadge({
  role,
  onClick,
  active,
}: {
  role: string;
  onClick?: () => void;
  active?: boolean;
}) {
  const style: CSSProperties = active
    ? { background: 'var(--accent-soft)', color: 'var(--accent)', borderColor: 'var(--accent-border)' }
    : { background: 'var(--surface-sunk)', color: 'var(--text-secondary)', borderColor: 'var(--border)' };
  const cls =
    'inline-flex items-center rounded border px-1.5 py-0.5 font-mono-code text-[10px] leading-none transition';
  if (onClick) {
    return (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onClick();
        }}
        style={style}
        className={`${cls} cursor-pointer hover:border-[var(--accent)] hover:text-[var(--accent)]`}
        title={`Filter by role: ${role}`}
      >
        {role}
      </button>
    );
  }
  return (
    <span style={style} className={cls}>
      {role}
    </span>
  );
}

export function LayerBadge({
  layer,
  onClick,
  active,
}: {
  layer: string;
  onClick?: () => void;
  active?: boolean;
}) {
  const style: CSSProperties = active
    ? { background: 'var(--accent)', color: 'var(--accent-contrast)', borderColor: 'var(--accent)' }
    : { background: 'var(--accent-soft)', color: 'var(--accent)', borderColor: 'var(--accent-border)' };
  const cls =
    'inline-flex items-center rounded border px-1.5 py-0.5 font-mono-code text-[10px] font-medium leading-none transition';
  if (onClick) {
    return (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onClick();
        }}
        style={style}
        className={`${cls} cursor-pointer hover:opacity-85`}
        title={`Filter by layer: ${layer}`}
      >
        {layer}
      </button>
    );
  }
  return (
    <span style={style} className={cls}>
      {layer}
    </span>
  );
}

export function TagPill({
  tag,
  onClick,
  active,
}: {
  tag: string;
  onClick?: () => void;
  active?: boolean;
}) {
  const style: CSSProperties = active
    ? { background: 'var(--accent)', color: 'var(--accent-contrast)', borderColor: 'var(--accent)' }
    : { background: 'var(--surface-sunk)', color: 'var(--text-secondary)', borderColor: 'var(--border)' };
  if (onClick) {
    return (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onClick();
        }}
        style={style}
        className="inline-flex items-center rounded border px-1.5 py-0.5 font-mono-code text-[10px] leading-none cursor-pointer transition hover:border-[var(--accent)] hover:text-[var(--accent)]"
        title={`Filter by tag: ${tag}`}
      >
        #{tag}
      </button>
    );
  }
  return (
    <span
      style={style}
      className="inline-flex items-center rounded border px-1.5 py-0.5 font-mono-code text-[10px] leading-none"
    >
      #{tag}
    </span>
  );
}
