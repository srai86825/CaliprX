import { ExternalLink, FileCode2, X } from 'lucide-react';
import type { FileRecord } from '../types';
import { LayerBadge, PriorityBadge, RoleBadge, TagPill } from './badges';

interface FilePreviewModalProps {
  file: FileRecord | null;
  detailUrl: string | null;
  onClose: () => void;
  onApplyFilter?: (patch: { layer?: string; role?: string; tag?: string; priority?: string }) => void;
}

export function FilePreviewModal({ file, detailUrl, onClose, onApplyFilter }: FilePreviewModalProps) {
  if (!file) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className="cm-pop w-full max-w-lg rounded-xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="flex items-start justify-between gap-3 px-5 py-4"
          style={{ borderBottom: '1px solid var(--border)' }}
        >
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <FileCode2 className="h-4 w-4 shrink-0" style={{ color: 'var(--accent)' }} />
              <h3 className="font-mono-code text-sm font-semibold break-words" style={{ color: 'var(--text)' }}>
                {file.path}
              </h3>
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              <PriorityBadge level={file.meta.priority.value} />
              <RoleBadge role={file.meta.role.value} />
              <LayerBadge
                layer={file.meta.layer.value}
                onClick={
                  onApplyFilter
                    ? () => {
                        onApplyFilter({ layer: file.meta.layer.value });
                        onClose();
                      }
                    : undefined
                }
              />
              <span className="font-mono-code text-[10px]" style={{ color: 'var(--text-muted)' }}>
                {file.lines} lines · {file.symbols.length} symbols
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1 transition hover:bg-[var(--surface-hover)]"
            style={{ color: 'var(--text-muted)' }}
            aria-label="Close file preview"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div
            className="rounded-lg p-3.5 text-xs leading-relaxed whitespace-pre-line"
            style={{ background: 'var(--surface-sunk)', border: '1px solid var(--border)', color: 'var(--text)' }}
          >
            {file.docstring ? (
              file.docstring
                .split(/\n\s*\n/)
                .map((para) => para.replace(/\n(?!\s*[-*•\d])/g, ' ').replace(/\s+/g, ' ').trim())
                .join('\n\n')
            ) : (
              <span className="italic" style={{ color: 'var(--text-muted)' }}>
                No module docstring yet. Check Validation tab to annotate this file.
              </span>
            )}
          </div>

          {file.meta.tags.value.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {file.meta.tags.value.map((t) => (
                <TagPill
                  key={t}
                  tag={t}
                  onClick={
                    onApplyFilter
                      ? () => {
                          onApplyFilter({ tag: t });
                          onClose();
                        }
                      : undefined
                  }
                />
              ))}
            </div>
          )}

          {file.exports.length > 0 && (
            <div>
              <div
                className="text-[10px] font-semibold uppercase tracking-wider mb-1.5"
                style={{ color: 'var(--text-muted)' }}
              >
                Top-Level Exports ({file.exports.length})
              </div>
              <div className="flex flex-wrap gap-1.5">
                {file.exports.slice(0, 14).map((ex) => (
                  <span
                    key={ex}
                    className="rounded px-2 py-0.5 font-mono-code text-[10px]"
                    style={{
                      background: 'var(--surface-sunk)',
                      border: '1px solid var(--border)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    {ex}
                  </span>
                ))}
                {file.exports.length > 14 && (
                  <span className="font-mono-code text-[10px] py-0.5" style={{ color: 'var(--text-muted)' }}>
                    +{file.exports.length - 14} more
                  </span>
                )}
              </div>
            </div>
          )}
        </div>

        <div
          className="flex items-center justify-between gap-2 px-5 py-3"
          style={{ borderTop: '1px solid var(--border)', background: 'var(--surface-sunk)' }}
        >
          <span className="font-mono-code text-[10px]" style={{ color: 'var(--text-muted)' }}>
            doc: {file.has_docstring ? 'present' : 'missing'} · @meta: {file.has_meta ? 'explicit' : 'default'}
          </span>
          <div className="flex items-center gap-2">
            <button type="button" onClick={onClose} className="cm-btn rounded-md px-3 py-1.5 text-xs font-medium">
              Close
            </button>
            {detailUrl && (
              <a
                href={detailUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="cm-btn-accent inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs"
              >
                Open in Detail
                <ExternalLink className="h-3 w-3" />
              </a>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
