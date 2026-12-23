import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ArrowRight,
  BookOpen,
  Code2,
  FileCode2,
  Layers,
  Loader2,
  Sparkles,
  Zap,
  AlertCircle,
} from 'lucide-react';
import { fetchGuide, generateGuideForVersion } from '../api';
import type { GuideData, LlmStatus } from '../types';

interface GuideViewProps {
  versionId: string;
  llmStatus?: LlmStatus;
  staticMode?: boolean;
  onPreviewFile: (path: string) => void;
  onOpenDefinition: (symId: string) => void;
  onTraceSymbol: (symId: string) => void;
  onOpenConfig: () => void;
}

function renderInlineCode(text: string): ReactNode[] {
  const parts = text.split(/(`[^`]+`)/g);
  return parts.map((part, i) =>
    part.startsWith('`') && part.endsWith('`') ? (
      <code
        key={i}
        className="rounded px-1 py-0.5 font-mono-code text-[0.9em]"
        style={{ background: 'var(--surface-sunk)', border: '1px solid var(--border)', color: 'var(--text)' }}
      >
        {part.slice(1, -1)}
      </code>
    ) : (
      part
    ),
  );
}

export function GuideView({
  versionId,
  llmStatus,
  staticMode = false,
  onPreviewFile,
  onOpenDefinition,
  onTraceSymbol,
  onOpenConfig,
}: GuideViewProps) {
  const [guide, setGuide] = useState<GuideData | null>(null);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeSection, setActiveSection] = useState<string>('tldr');
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = scrollContainerRef.current;
    if (!container || !guide) return;
    const sectionIds = ['tldr', 'overview', 'flow', 'subsystems', 'entrypoints', 'gotchas', 'reading'];
    const handleScroll = () => {
      const containerTop = container.getBoundingClientRect().top;
      let current = sectionIds[0];
      for (const id of sectionIds) {
        const el = container.querySelector<HTMLElement>(`#${id}`);
        if (!el) continue;
        const offset = el.getBoundingClientRect().top - containerTop;
        if (offset <= 140) current = id;
      }
      // If scrolled to the very bottom, highlight the last section
      if (container.scrollHeight - container.scrollTop - container.clientHeight < 24) {
        current = sectionIds[sectionIds.length - 1];
      }
      setActiveSection(current);
    };
    handleScroll();
    container.addEventListener('scroll', handleScroll, { passive: true });
    return () => container.removeEventListener('scroll', handleScroll);
  }, [guide]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetchGuide(versionId)
      .then((res) => {
        if (!cancelled) setGuide(res);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [versionId]);

  async function handleGenerate() {
    setGenerating(true);
    setError(null);
    try {
      const res = await generateGuideForVersion(versionId);
      setGuide(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setGenerating(false);
    }
  }

  if (loading) {
    return (
      <div className="flex h-full items-center justify-center" style={{ background: 'var(--bg)', color: 'var(--text-muted)' }}>
        <Loader2 className="mr-2 h-4 w-4 animate-spin" style={{ color: 'var(--accent)' }} />
        Loading handbook...
      </div>
    );
  }

  if (!guide) {
    return (
      <div className="flex h-full items-center justify-center p-6" style={{ background: 'var(--bg)' }}>
        <div className="cm-card max-w-lg rounded-2xl p-8 text-center space-y-4">
          <div
            className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl"
            style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}
          >
            <BookOpen className="h-5 w-5" />
          </div>
          <h2 className="text-base font-semibold" style={{ color: 'var(--text)' }}>
            No Architecture Guide for this snapshot yet
          </h2>
          <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
            Generate a structured 3–4 page handbook with TL;DR, end-to-end flow walkthrough, subsystems, entry points, gotchas, and validated deep-links directly to every file and function.
          </p>
          {!staticMode && llmStatus && !llmStatus.configured && (
            <div
              className="flex items-start gap-2 rounded-lg p-3 text-left text-xs"
              style={{ background: 'var(--high-soft)', border: '1px solid var(--high-border)', color: 'var(--high)' }}
            >
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>
                <strong>AI credentials missing:</strong> {llmStatus.message}
              </span>
            </div>
          )}
          {staticMode && (
            <div
              className="rounded-lg p-3 text-left text-xs"
              style={{ background: 'var(--high-soft)', border: '1px solid var(--high-border)', color: 'var(--high)' }}
            >
              Static deployment mode: this snapshot was exported without a pre-generated guide. Run <code>guide_generator.py</code> locally with your AI <code>.env</code> credentials before exporting, or connect a backend.
            </div>
          )}
          {error && (
            <div
              className="rounded-lg p-3 text-left text-xs"
              style={{ background: 'var(--critical-soft)', border: '1px solid var(--critical-border)', color: 'var(--critical)' }}
            >
              {error}
            </div>
          )}
          {!staticMode && (
            <div className="flex items-center justify-center gap-2 pt-2">
              <button
                type="button"
                disabled={generating || Boolean(llmStatus && !llmStatus.configured)}
                onClick={handleGenerate}
                className="cm-btn-accent inline-flex items-center gap-1.5 rounded-md px-4 py-2 text-xs"
              >
                {generating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                {generating ? 'Generating guide...' : 'Generate Guide with LLM'}
              </button>
              <button type="button" onClick={onOpenConfig} className="cm-btn rounded-md px-3 py-2 text-xs">
                Configure LLM
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  const toc = [
    { id: 'tldr', label: 'TL;DR' },
    { id: 'overview', label: 'Mental Model' },
    { id: 'flow', label: 'Data Flow' },
    { id: 'subsystems', label: 'Subsystems' },
    { id: 'entrypoints', label: 'Entry Points' },
    { id: 'gotchas', label: 'Gotchas & Rules' },
    { id: 'reading', label: 'Reading Order' },
  ];

  return (
    <div className="flex h-full overflow-hidden" style={{ background: 'var(--bg)' }}>
      {/* Sticky TOC Sidebar */}
      <aside
        className="hidden lg:flex w-56 shrink-0 flex-col p-4 space-y-4 overflow-y-auto"
        style={{ background: 'var(--surface)', borderRight: '1px solid var(--border)' }}
      >
        <div className="text-[10px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
          Contents
        </div>
        <nav className="space-y-1">
          {toc.map((item) => {
            const isActive = activeSection === item.id;
            return (
              <a
                key={item.id}
                href={`#${item.id}`}
                onClick={(e) => {
                  e.preventDefault();
                  setActiveSection(item.id);
                  const target = scrollContainerRef.current?.querySelector<HTMLElement>(`#${item.id}`);
                  target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }}
                style={
                  isActive
                    ? {
                        background: 'var(--accent-soft)',
                        color: 'var(--accent)',
                        boxShadow: 'inset 2px 0 0 var(--accent)',
                        fontWeight: 600,
                      }
                    : { color: 'var(--text-secondary)' }
                }
                className="block rounded-md px-2.5 py-1.5 text-xs transition hover:bg-[var(--surface-hover)]"
              >
                {item.label}
              </a>
            );
          })}
        </nav>

        <div className="mt-auto pt-4 space-y-2" style={{ borderTop: '1px solid var(--border)' }}>
          <div className="font-mono-code text-[10px]" style={{ color: 'var(--text-muted)' }}>
            <div>model: {guide.model}</div>
            <div className="mt-0.5">{new Date(guide.generated_at).toLocaleString()}</div>
          </div>
          {!staticMode && (
            <button
              type="button"
              disabled={generating || Boolean(llmStatus && !llmStatus.configured)}
              onClick={handleGenerate}
              className="cm-btn w-full inline-flex items-center justify-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium disabled:opacity-50"
            >
              {generating ? <Loader2 className="h-3 w-3 animate-spin" /> : <Sparkles className="h-3 w-3" />}
              {generating ? 'Regenerating...' : 'Regenerate Guide'}
            </button>
          )}
        </div>
      </aside>

      {/* Main Editorial Handbook Column */}
      <div ref={scrollContainerRef} className="flex-1 overflow-y-auto scroll-smooth">
        <article className="mx-auto max-w-3xl px-6 py-8 space-y-10">
          {error && (
            <div
              className="rounded-lg p-3 text-xs"
              style={{ background: 'var(--critical-soft)', border: '1px solid var(--critical-border)', color: 'var(--critical)' }}
            >
              {error}
            </div>
          )}

          {/* Header */}
          <header className="space-y-2 pb-6" style={{ borderBottom: '1px solid var(--border)' }}>
            <div className="flex items-center gap-2 font-mono-code text-[10px] uppercase tracking-wider" style={{ color: 'var(--accent)' }}>
              <BookOpen className="h-3.5 w-3.5" /> Architecture Handbook · {guide.snapshot_name}
            </div>
            <h1 className="text-2xl font-bold tracking-tight" style={{ color: 'var(--text)' }}>
              {guide.title}
            </h1>
            <p className="font-mono-code text-[11px]" style={{ color: 'var(--text-muted)' }}>
              Generated {new Date(guide.generated_at).toLocaleString()} via {guide.model} · Click any file or symbol chip to inspect or open in a new tab.
            </p>
          </header>

          {/* TL;DR */}
          <section
            id="tldr"
            className="scroll-mt-6 rounded-xl p-5 space-y-2"
            style={{
              background: 'var(--accent-soft)',
              border: '1px solid var(--accent-border)',
            }}
          >
            <div className="text-[10px] font-bold uppercase tracking-wider" style={{ color: 'var(--accent)' }}>
              TL;DR
            </div>
            <p className="text-sm leading-relaxed font-medium" style={{ color: 'var(--text)' }}>
              {renderInlineCode(guide.tldr)}
            </p>
          </section>

          {/* Mental Model */}
          <section id="overview" className="scroll-mt-6 space-y-3">
            <h2 className="text-lg font-semibold tracking-tight" style={{ color: 'var(--text)' }}>
              Mental Model
            </h2>
            <p className="text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              {renderInlineCode(guide.architecture_overview.summary)}
            </p>
            <ul className="space-y-2 pt-1">
              {guide.architecture_overview.mental_model_bullets.map((b, i) => (
                <li key={i} className="flex items-start gap-2.5 text-sm" style={{ color: 'var(--text)' }}>
                  <span
                    className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full"
                    style={{ background: 'var(--accent)' }}
                  />
                  <span className="leading-relaxed">{renderInlineCode(b)}</span>
                </li>
              ))}
            </ul>
          </section>

          {/* Data Flow Walkthrough */}
          <section id="flow" className="scroll-mt-6 space-y-4">
            <h2 className="text-lg font-semibold tracking-tight" style={{ color: 'var(--text)' }}>
              End-to-End Flow
            </h2>
            <div className="space-y-3">
              {guide.data_flow_walkthrough.map((step) => (
                <div key={step.step} className="cm-card rounded-xl p-4 space-y-2.5">
                  <div className="flex items-center gap-2.5">
                    <span
                      className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full font-mono-code text-xs font-bold"
                      style={{ background: 'var(--accent)', color: 'var(--accent-contrast)' }}
                    >
                      {step.step}
                    </span>
                    <h3 className="text-sm font-semibold" style={{ color: 'var(--text)' }}>
                      {step.title}
                    </h3>
                  </div>
                  <p className="text-xs leading-relaxed pl-8" style={{ color: 'var(--text-secondary)' }}>
                    {renderInlineCode(step.summary)}
                  </p>
                  {step.refs.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pl-8 pt-1">
                      {step.refs.map((ref, idx) =>
                        ref.type === 'symbol' && ref.symbol_id ? (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => onOpenDefinition(ref.symbol_id!)}
                            className="inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono-code text-[10px] transition hover:opacity-80"
                            style={{ background: 'var(--teal-soft)', borderColor: 'var(--teal-border)', color: 'var(--teal)' }}
                          >
                            <Code2 className="h-2.5 w-2.5" />
                            {ref.label}
                          </button>
                        ) : (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => onPreviewFile(ref.path)}
                            className="inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono-code text-[10px] transition hover:opacity-80"
                            style={{ background: 'var(--surface-sunk)', borderColor: 'var(--border)', color: 'var(--text-secondary)' }}
                          >
                            <FileCode2 className="h-2.5 w-2.5" />
                            {ref.label}
                          </button>
                        ),
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </section>

          {/* Subsystems */}
          <section id="subsystems" className="scroll-mt-6 space-y-4">
            <h2 className="text-lg font-semibold tracking-tight" style={{ color: 'var(--text)' }}>
              Subsystems
            </h2>
            <div className="space-y-4">
              {guide.subsystems.map((sub, i) => (
                <div key={i} className="cm-card rounded-xl p-5 space-y-4">
                  <div>
                    <div className="flex items-center gap-2">
                      <Layers className="h-4 w-4" style={{ color: 'var(--accent)' }} />
                      <h3 className="text-sm font-semibold" style={{ color: 'var(--text)' }}>
                        {sub.name}
                      </h3>
                    </div>
                    <p className="mt-1.5 text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                      {sub.purpose}
                    </p>
                  </div>

                  {sub.key_files.length > 0 && (
                    <div className="space-y-1.5">
                      <div className="text-[10px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                        Key Files
                      </div>
                      <div className="space-y-1.5">
                        {sub.key_files.map((kf) => (
                          <div
                            key={kf.path}
                            className="flex flex-col sm:flex-row sm:items-baseline gap-1 sm:gap-2 rounded-lg px-3 py-2 text-xs"
                            style={{ background: 'var(--surface-sunk)', border: '1px solid var(--border)' }}
                          >
                            <button
                              type="button"
                              onClick={() => onPreviewFile(kf.path)}
                              className="inline-flex items-center gap-1 font-mono-code text-[11px] font-medium shrink-0 hover:underline text-left"
                              style={{ color: 'var(--accent)' }}
                            >
                              <FileCode2 className="h-3 w-3" />
                              {kf.path}
                            </button>
                            <span style={{ color: 'var(--text-secondary)' }}>{kf.summary}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {sub.key_symbols.length > 0 && (
                    <div className="space-y-1.5">
                      <div className="text-[10px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                        Key Symbols
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {sub.key_symbols.map((ks) => (
                          <button
                            key={ks.symbol_id}
                            type="button"
                            onClick={() => onOpenDefinition(ks.symbol_id)}
                            title={ks.why}
                            className="inline-flex items-center gap-1 rounded-md border px-2 py-1 font-mono-code text-[10px] transition hover:opacity-80"
                            style={{ background: 'var(--teal-soft)', borderColor: 'var(--teal-border)', color: 'var(--teal)' }}
                          >
                            <Code2 className="h-2.5 w-2.5" />
                            {ks.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </section>

          {/* Entry Points */}
          <section id="entrypoints" className="scroll-mt-6 space-y-4">
            <h2 className="text-lg font-semibold tracking-tight" style={{ color: 'var(--text)' }}>
              Entry Points
            </h2>
            <div className="space-y-2.5">
              {guide.entry_points_guide.map((ep) => (
                <div key={ep.symbol_id} className="cm-card rounded-xl p-4 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => onOpenDefinition(ep.symbol_id)}
                      className="inline-flex items-center gap-1.5 font-mono-code text-xs font-semibold hover:underline"
                      style={{ color: 'var(--critical)' }}
                    >
                      <Zap className="h-3.5 w-3.5" />
                      {ep.label}
                    </button>
                    <button
                      type="button"
                      onClick={() => onTraceSymbol(ep.symbol_id)}
                      className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-medium"
                      style={{ background: 'var(--accent-soft)', color: 'var(--accent)', border: '1px solid var(--accent-border)' }}
                    >
                      Trace on Canvas <ArrowRight className="h-2.5 w-2.5" />
                    </button>
                  </div>
                  <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                    {ep.summary}
                  </p>
                  {ep.downstream_highlights.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      <span className="font-mono-code text-[10px]" style={{ color: 'var(--text-muted)' }}>calls →</span>
                      {ep.downstream_highlights.map((dh) => (
                        <button
                          key={dh.symbol_id}
                          type="button"
                          onClick={() => onOpenDefinition(dh.symbol_id)}
                          className="rounded border px-1.5 py-0.5 font-mono-code text-[10px] hover:underline"
                          style={{ background: 'var(--surface-sunk)', borderColor: 'var(--border)', color: 'var(--text)' }}
                        >
                          {dh.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </section>

          {/* Gotchas */}
          <section id="gotchas" className="scroll-mt-6 space-y-3">
            <h2 className="text-lg font-semibold tracking-tight" style={{ color: 'var(--text)' }}>
              Gotchas &amp; Conventions
            </h2>
            <div className="cm-card rounded-xl p-4 space-y-2.5">
              {guide.gotchas_and_conventions.map((g, i) => (
                <div key={i} className="flex items-start gap-2.5 text-xs leading-relaxed" style={{ color: 'var(--text)' }}>
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" style={{ color: 'var(--high)' }} />
                  <span>{renderInlineCode(g)}</span>
                </div>
              ))}
            </div>
          </section>

          {/* Reading Order */}
          <section id="reading" className="scroll-mt-6 space-y-3 pb-8">
            <h2 className="text-lg font-semibold tracking-tight" style={{ color: 'var(--text)' }}>
              Recommended Reading Order
            </h2>
            <div className="space-y-2">
              {guide.reading_order.map((item) => (
                <div
                  key={`${item.order}-${item.path}`}
                  className="cm-card flex items-start gap-3 rounded-xl px-4 py-3"
                >
                  <span
                    className="font-mono-code text-xs font-bold shrink-0 w-5"
                    style={{ color: 'var(--accent)' }}
                  >
                    {item.order}.
                  </span>
                  <div className="min-w-0">
                    <button
                      type="button"
                      onClick={() => onPreviewFile(item.path)}
                      className="font-mono-code text-xs font-semibold hover:underline text-left"
                      style={{ color: 'var(--text)' }}
                    >
                      {item.path}
                    </button>
                    <p className="mt-0.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
                      {item.why}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </section>
        </article>
      </div>
    </div>
  );
}
