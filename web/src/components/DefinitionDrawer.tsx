import { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Crosshair,
  ExternalLink,
  FileCode2,
  Loader2,
  X,
  Zap,
} from 'lucide-react';
import { fetchSourceSnippet } from '../api';
import type { GraphData, SourceSnippet, SymbolRecord } from '../types';
import type { AdjacencyIndex } from '../lib/filterGraph';
import { highlightPythonBlock } from '../lib/highlightPython';
import { parseSignature } from '../lib/parseSignature';
import { LayerBadge, PriorityBadge, RoleBadge, SourceBadge, TagPill } from './badges';

interface DefinitionDrawerProps {
  symbol: SymbolRecord | null;
  graph: GraphData;
  adj: AdjacencyIndex;
  staticMode?: boolean;
  fileDetailUrl: string | null;
  symbolShareUrl: string | null;
  onClose: () => void;
  onTraceAsRoot: (symId: string) => void;
  onPreviewFile: (path: string) => void;
  onApplyFilter: (patch: { priority?: string; role?: string; layer?: string; tag?: string }) => void;
}

export function DefinitionDrawer({
  symbol,
  graph,
  adj,
  staticMode = false,
  fileDetailUrl,
  symbolShareUrl,
  onClose,
  onTraceAsRoot,
  onPreviewFile,
  onApplyFilter,
}: DefinitionDrawerProps) {
  const [snippet, setSnippet] = useState<SourceSnippet | null>(null);
  const [loadingCode, setLoadingCode] = useState(false);
  const [codeError, setCodeError] = useState<string | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);

  useEffect(() => {
    if (!symbol) return;
    if (staticMode) {
      setLoadingCode(false);
      setCodeError(null);
      setSnippet(null);
      return;
    }
    let cancelled = false;
    setLoadingCode(true);
    setCodeError(null);
    setSnippet(null);
    fetchSourceSnippet(symbol.file_path, symbol.line, symbol.end_line)
      .then((res) => {
        if (!cancelled) setSnippet(res);
      })
      .catch((err) => {
        if (!cancelled) setCodeError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (!cancelled) setLoadingCode(false);
      });
    return () => {
      cancelled = true;
    };
  }, [symbol?.id, staticMode]);

  if (!symbol) return null;

  const parsedSig = parseSignature(symbol.signature);
  const callers = Array.from(
    new Map((adj.incoming.get(symbol.id) ?? []).map((e) => [e.from, e])).values(),
  );
  const callees = Array.from(
    new Map(
      (adj.outgoing.get(symbol.id) ?? []).filter((e) => !e.to.startsWith('ext::')).map((e) => [e.to, e]),
    ).values(),
  );

  const metaRows = [
    { key: 'priority', value: symbol.meta.priority.value, source: symbol.meta.priority.source },
    { key: 'role', value: symbol.meta.role.value, source: symbol.meta.role.source },
    { key: 'layer', value: symbol.meta.layer.value, source: symbol.meta.layer.source },
    {
      key: 'tags',
      value: symbol.meta.tags.value.length ? symbol.meta.tags.value.join(', ') : '(none)',
      source: symbol.meta.tags.source,
    },
    { key: 'skip_children', value: String(symbol.meta.skip_children.value), source: symbol.meta.skip_children.source },
  ];

  async function copyLink() {
    if (!symbolShareUrl) return;
    try {
      await navigator.clipboard.writeText(window.location.origin + symbolShareUrl);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 1600);
    } catch {
      // ignore
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/40 backdrop-blur-[1px]"
      onClick={onClose}
    >
      <div
        className="cm-pop flex h-full w-full max-w-xl flex-col overflow-hidden"
        style={{ borderLeft: '1px solid var(--border-strong)' }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          className="flex items-start justify-between gap-3 px-5 py-4"
          style={{ borderBottom: '1px solid var(--border)' }}
        >
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              {symbol.is_entrypoint && (
                <span
                  className="inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono-code text-[10px] font-medium"
                  style={{
                    background: 'var(--critical-soft)',
                    borderColor: 'var(--critical-border)',
                    color: 'var(--critical)',
                  }}
                >
                  <Zap className="h-2.5 w-2.5" />
                  {symbol.entrypoint_label}
                </span>
              )}
              <h2 className="font-mono-code text-base font-semibold break-words" style={{ color: 'var(--text)' }}>
                {symbol.qualname}
              </h2>
            </div>

            <button
              type="button"
              onClick={() => onPreviewFile(symbol.file_path)}
              className="mt-1 inline-flex items-center gap-1.5 font-mono-code text-xs transition hover:underline"
              style={{ color: 'var(--accent)' }}
            >
              <FileCode2 className="h-3.5 w-3.5" />
              {symbol.file_path}:{symbol.line}–{symbol.end_line}
            </button>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1.5 transition hover:bg-[var(--surface-hover)]"
            style={{ color: 'var(--text-muted)' }}
            aria-label="Close definition"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Action Row */}
        <div
          className="flex flex-wrap items-center gap-2 px-5 py-2.5"
          style={{ borderBottom: '1px solid var(--border)', background: 'var(--surface-sunk)' }}
        >
          <button
            type="button"
            onClick={() => {
              onTraceAsRoot(symbol.id);
              onClose();
            }}
            className="cm-btn-accent inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs"
          >
            <Crosshair className="h-3.5 w-3.5" />
            Trace as Root
          </button>

          {fileDetailUrl && (
            <a
              href={fileDetailUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="cm-btn inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium"
            >
              Open File in New Tab
              <ExternalLink className="h-3 w-3" />
            </a>
          )}

          {symbolShareUrl && (
            <button
              type="button"
              onClick={copyLink}
              className="cm-btn ml-auto inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs"
            >
              {copiedUrl ? (
                <Check className="h-3.5 w-3.5" style={{ color: 'var(--teal)' }} />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              {copiedUrl ? 'Copied' : 'Copy Link'}
            </button>
          )}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* Parameters & Return Type */}
          <div className="rounded-lg p-3.5 space-y-2" style={{ background: 'var(--surface-sunk)', border: '1px solid var(--border)' }}>
            <div className="text-[10px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
              Signature
            </div>
            <div className="space-y-1">
              <div className="text-[11px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                Parameters ({parsedSig.params.length})
              </div>
              {parsedSig.params.length === 0 ? (
                <div className="font-mono-code text-xs" style={{ color: 'var(--text-muted)' }}>none</div>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {parsedSig.params.map((p, i) => (
                    <span
                      key={i}
                      className="rounded px-2 py-0.5 font-mono-code text-[11px]"
                      style={{ background: 'var(--surface)', border: '1px solid var(--border)', color: 'var(--text)' }}
                    >
                      {p.name}
                      {p.type && <span style={{ color: 'var(--text-muted)' }}>: {p.type}</span>}
                    </span>
                  ))}
                </div>
              )}
            </div>
            <div className="pt-1 flex items-center gap-2 font-mono-code text-xs">
              <span style={{ color: 'var(--text-muted)' }}>Returns →</span>
              <span
                className="rounded px-2 py-0.5 font-medium"
                style={{ background: 'var(--teal-soft)', color: 'var(--teal)', border: '1px solid var(--teal-border)' }}
              >
                {parsedSig.returnType || 'untyped'}
              </span>
            </div>
          </div>

          {/* Docstring */}
          <div className="space-y-1.5">
            <div className="text-[10px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
              Description
            </div>
            <p className="whitespace-pre-line text-sm leading-relaxed" style={{ color: 'var(--text)' }}>
              {symbol.docstring || (
                <span className="italic text-xs" style={{ color: 'var(--text-muted)' }}>Missing docstring.</span>
              )}
            </p>
          </div>

          {/* Clickable Filter Pills */}
          <div className="space-y-1.5">
            <div className="text-[10px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
              Filters (click any pill to filter)
            </div>
            <div className="flex flex-wrap gap-1.5">
              <PriorityBadge
                level={symbol.meta.priority.value}
                onClick={() => onApplyFilter({ priority: symbol.meta.priority.value })}
              />
              <RoleBadge
                role={symbol.meta.role.value}
                onClick={() => onApplyFilter({ role: symbol.meta.role.value })}
              />
              <LayerBadge
                layer={symbol.meta.layer.value}
                onClick={() => onApplyFilter({ layer: symbol.meta.layer.value })}
              />
              {symbol.meta.tags.value.map((t) => (
                <TagPill key={t} tag={t} onClick={() => onApplyFilter({ tag: t })} />
              ))}
            </div>
          </div>

          {/* Metadata Provenance Table */}
          <div className="space-y-1.5">
            <div className="text-[10px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
              Metadata Provenance
            </div>
            <div className="rounded-lg overflow-hidden" style={{ border: '1px solid var(--border)' }}>
              {metaRows.map((r, i) => (
                <div
                  key={r.key}
                  className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                  style={{
                    background: i % 2 === 0 ? 'var(--surface)' : 'var(--surface-sunk)',
                    borderTop: i > 0 ? '1px solid var(--border)' : undefined,
                  }}
                >
                  <div className="min-w-0 flex items-baseline gap-2">
                    <span className="font-mono-code text-[11px] shrink-0" style={{ color: 'var(--text-muted)' }}>
                      {r.key}
                    </span>
                    <span className="font-mono-code text-xs break-words" style={{ color: 'var(--text)' }}>
                      {r.value}
                    </span>
                  </div>
                  <SourceBadge source={r.source} />
                </div>
              ))}
            </div>
          </div>

          {/* Source Code Peek */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                Source Definition
              </span>
              {snippet && (
                <span className="font-mono-code text-[10px]" style={{ color: 'var(--text-muted)' }}>
                  L{snippet.start_line}–L{snippet.end_line}
                  {snippet.truncated ? ' (truncated)' : ''}
                </span>
              )}
            </div>
            <div
              className="code-dark-scroll rounded-lg overflow-auto max-h-80 font-mono-code text-[11px] leading-relaxed p-3"
              style={
                staticMode
                  ? { background: 'var(--surface-sunk)', color: 'var(--text-secondary)', border: '1px solid var(--border)' }
                  : { background: 'var(--code-bg)', color: 'var(--code-text)', border: '1px solid var(--border)' }
              }
            >
              {staticMode ? (
                <div className="space-y-1 font-sans text-xs leading-relaxed">
                  <p className="font-medium" style={{ color: 'var(--text)' }}>
                    Raw source preview isn’t included in static deployments.
                  </p>
                  <p style={{ color: 'var(--text-muted)' }}>
                    Signature, docstring, metadata, and call edges are shown above. Run{' '}
                    <code className="font-mono-code text-[11px]" style={{ color: 'var(--text-secondary)' }}>uvx caliprx</code>{' '}
                    locally to inspect the full source lines ({symbol.file_path}:{symbol.line}–{symbol.end_line}).
                  </p>
                </div>
              ) : (
                <>
                  {loadingCode && (
                    <div className="flex items-center gap-2 py-4 justify-center text-zinc-400">
                      <Loader2 className="h-4 w-4 animate-spin" /> Loading source...
                    </div>
                  )}
                  {codeError && <div className="text-rose-400 text-xs">{codeError}</div>}
                  {snippet && (
                    <pre className="m-0">
                      {highlightPythonBlock(snippet.code).map((lineNodes, idx) => (
                        <div key={idx} className="flex">
                          <span className="w-10 shrink-0 select-none pr-3 text-right opacity-40">
                            {snippet.start_line + idx}
                          </span>
                          <span className="whitespace-pre">{lineNodes}</span>
                        </div>
                      ))}
                    </pre>
                  )}
                </>
              )}
            </div>
          </div>

          {/* Callers & Callees */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <div className="text-[10px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                Called By ({callers.length})
              </div>
              <div className="space-y-1 max-h-40 overflow-y-auto">
                {callers.length === 0 ? (
                  <div className="text-xs italic" style={{ color: 'var(--text-muted)' }}>No internal callers</div>
                ) : (
                  callers.map((e) => {
                    const s = graph.symbols[e.from];
                    if (!s) return null;
                    return (
                      <button
                        key={e.from}
                        type="button"
                        onClick={() => {
                          onTraceAsRoot(s.id);
                          onClose();
                        }}
                        className="w-full rounded px-2 py-1 text-left font-mono-code text-[11px] truncate transition hover:bg-[var(--surface-hover)]"
                        style={{ border: '1px solid var(--border)', color: 'var(--text)' }}
                      >
                        {s.qualname}
                      </button>
                    );
                  })
                )}
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="text-[10px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                Calls ({callees.length})
              </div>
              <div className="space-y-1 max-h-40 overflow-y-auto">
                {callees.length === 0 ? (
                  <div className="text-xs italic" style={{ color: 'var(--text-muted)' }}>No internal calls</div>
                ) : (
                  callees.map((e) => {
                    const s = graph.symbols[e.to];
                    if (!s) return null;
                    return (
                      <button
                        key={e.to}
                        type="button"
                        onClick={() => {
                          onTraceAsRoot(s.id);
                          onClose();
                        }}
                        className="w-full rounded px-2 py-1 text-left font-mono-code text-[11px] truncate transition hover:bg-[var(--surface-hover)]"
                        style={{ border: '1px solid var(--border)', color: 'var(--text)' }}
                      >
                        {s.qualname}
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
