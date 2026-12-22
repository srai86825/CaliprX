import { useEffect, useState } from 'react';
import { Check, Info, RefreshCw, Save, Settings2, Zap } from 'lucide-react';
import { saveConfig, saveIgnore } from '../api';
import type { AppConfig, ManifestData } from '../types';

interface ConfigViewProps {
  config: AppConfig;
  manifest: ManifestData;
  onSaved: () => void;
  onOpenSync: () => void;
}

export function ConfigView({ config, manifest, onSaved, onOpenSync }: ConfigViewProps) {
  const [configText, setConfigText] = useState(() => JSON.stringify(config.raw_config || config, null, 2));
  const [ignoreText, setIgnoreText] = useState(() => config.ignore_text || '');
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<{ kind: 'ok' | 'err'; msg: string } | null>(null);

  useEffect(() => {
    setConfigText(JSON.stringify(config.raw_config || config, null, 2));
    setIgnoreText(config.ignore_text || '');
  }, [config]);

  async function handleSaveAll(thenSync = false) {
    setSaving(true);
    setStatus(null);
    try {
      const parsed = JSON.parse(configText);
      await saveConfig(parsed);
      const ig = await saveIgnore(ignoreText);
      if (ig.errors.length > 0) {
        setStatus({ kind: 'err', msg: `Saved config, but .docignore has regex errors: ${ig.errors.join('; ')}` });
      } else {
        setStatus({
          kind: 'ok',
          msg: 'Saved config.json & .docignore. Existing snapshots stay immutable — run Sync to apply.',
        });
      }
      onSaved();
      if (thenSync) onOpenSync();
    } catch (err) {
      setStatus({ kind: 'err', msg: err instanceof Error ? err.message : String(err) });
    } finally {
      setSaving(false);
    }
  }

  const snapCfg = manifest.config_snapshot;

  return (
    <div className="h-full overflow-y-auto p-6" style={{ background: 'var(--bg)' }}>
      <div className="mx-auto max-w-5xl space-y-6">
        {/* Header */}
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="flex items-center gap-2 text-lg font-bold tracking-tight" style={{ color: 'var(--text)' }}>
              <Settings2 className="h-5 w-5" style={{ color: 'var(--accent)' }} />
              Configuration &amp; How Detection Works
            </h1>
            <p className="mt-1 text-xs" style={{ color: 'var(--text-secondary)' }}>
              Each sync snapshot freezes the config used to create it. Editing below applies to future syncs without corrupting historical snapshots.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={saving}
              onClick={() => handleSaveAll(false)}
              className="cm-btn inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium"
            >
              <Save className="h-3.5 w-3.5" /> Save Changes
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => handleSaveAll(true)}
              className="cm-btn-accent inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs"
            >
              <RefreshCw className="h-3.5 w-3.5" /> Save &amp; Sync
            </button>
          </div>
        </div>

        {status && (
          <div
            className="flex items-center gap-2 rounded-lg p-3 text-xs"
            style={
              status.kind === 'ok'
                ? { background: 'var(--teal-soft)', border: '1px solid var(--teal-border)', color: 'var(--teal)' }
                : { background: 'var(--critical-soft)', border: '1px solid var(--critical-border)', color: 'var(--critical)' }
            }
          >
            {status.kind === 'ok' ? <Check className="h-4 w-4 shrink-0" /> : <Info className="h-4 w-4 shrink-0" />}
            {status.msg}
          </div>
        )}

        {/* Explainer Cards */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div className="cm-card rounded-xl p-4 space-y-1.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold" style={{ color: 'var(--critical)' }}>
              <Zap className="h-3.5 w-3.5" /> Entry Points
            </div>
            <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              Detected automatically via <code>entry_point_decorators</code> (e.g. <code>app.post</code>, <code>router.get</code>). Add any custom decorator to surface new roots on the left sidebar of Call Tree.
            </p>
          </div>

          <div className="cm-card rounded-xl p-4 space-y-1.5">
            <div className="text-xs font-semibold" style={{ color: 'var(--accent)' }}>
              Layers &amp; @meta Precedence
            </div>
            <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              <strong>1. explicit</strong> (<code>@meta</code> in docstring/comment) overrides everything.<br />
              <strong>2. rule</strong> (<code>layer_rules</code> regex or decorator).<br />
              <strong>3. default</strong> (<code>defaults</code> fallback in <code>config.json</code>).
            </p>
          </div>

          <div className="cm-card rounded-xl p-4 space-y-1.5">
            <div className="text-xs font-semibold" style={{ color: 'var(--teal)' }}>
              .docignore vs Scan Profiles
            </div>
            <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              <code>.docignore</code> permanently skips noise (venvs, caches, logs). <strong>Profiles</strong> temporarily narrow focus (e.g. <code>custom-only</code> vs <code>full-repo</code>) without touching <code>.docignore</code>.
            </p>
          </div>
        </div>

        {/* Active Snapshot Frozen Rules */}
        <div className="cm-card rounded-xl p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
              Current Snapshot Settings ({manifest.name})
            </h2>
            <span className="font-mono-code text-[10px]" style={{ color: 'var(--text-muted)' }}>
              profile: {manifest.profile} · lang: {manifest.language}
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <div className="space-y-1.5">
              <div className="text-[10px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                Entry Point Decorators
              </div>
              <div className="flex flex-wrap gap-1">
                {(snapCfg?.entry_point_decorators || config.entry_point_decorators || []).map((d) => (
                  <span
                    key={d}
                    className="rounded px-2 py-0.5 font-mono-code text-[10px]"
                    style={{ background: 'var(--critical-soft)', color: 'var(--critical)', border: '1px solid var(--critical-border)' }}
                  >
                    @{d}
                  </span>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="text-[10px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                Layer Rules (first regex match wins)
              </div>
              <div className="space-y-1">
                {(snapCfg?.layer_rules || config.layer_rules).map((r, i) => (
                  <div
                    key={i}
                    className="flex items-center justify-between gap-2 rounded px-2 py-1 font-mono-code text-[10px]"
                    style={{ background: 'var(--surface-sunk)', border: '1px solid var(--border)' }}
                  >
                    <span className="truncate" style={{ color: 'var(--text-secondary)' }}>{r.pattern}</span>
                    <span style={{ color: 'var(--accent)' }}>{r.layer}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Live Editable Editors */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="cm-card rounded-xl overflow-hidden flex flex-col">
            <div className="px-4 py-2.5 flex items-center justify-between" style={{ borderBottom: '1px solid var(--border)', background: 'var(--surface-sunk)' }}>
              <span className="font-mono-code text-xs font-semibold" style={{ color: 'var(--text)' }}>
                config.json
              </span>
              <span className="font-mono-code text-[10px]" style={{ color: 'var(--text-muted)' }}>
                profiles · layers · entrypoints · llm
              </span>
            </div>
            <textarea
              id="config-json-editor"
              name="configJson"
              aria-label="config.json editor"
              value={configText}
              onChange={(e) => setConfigText(e.target.value)}
              spellCheck={false}
              className="code-dark-scroll flex-1 min-h-[380px] p-3.5 font-mono-code text-[11px] leading-relaxed focus:outline-none"
              style={{ background: 'var(--code-bg)', color: 'var(--code-text)', border: 'none', resize: 'vertical' }}
            />
          </div>

          <div className="cm-card rounded-xl overflow-hidden flex flex-col">
            <div className="px-4 py-2.5 flex items-center justify-between" style={{ borderBottom: '1px solid var(--border)', background: 'var(--surface-sunk)' }}>
              <span className="font-mono-code text-xs font-semibold" style={{ color: 'var(--text)' }}>
                .docignore
              </span>
              <span className="font-mono-code text-[10px]" style={{ color: 'var(--text-muted)' }}>
                regex lines · # comment · ! negate
              </span>
            </div>
            <textarea
              id="docignore-editor"
              name="docignore"
              aria-label=".docignore editor"
              value={ignoreText}
              onChange={(e) => setIgnoreText(e.target.value)}
              spellCheck={false}
              className="code-dark-scroll flex-1 min-h-[380px] p-3.5 font-mono-code text-[11px] leading-relaxed focus:outline-none"
              style={{ background: 'var(--code-bg)', color: 'var(--code-text)', border: 'none', resize: 'vertical' }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
