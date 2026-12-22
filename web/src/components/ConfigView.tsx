import { useEffect, useState } from 'react';
import { AlertTriangle, Check, Info, RefreshCw, Save, Settings2, Wand2, X, Zap } from 'lucide-react';
import { saveConfig, saveIgnore } from '../api';
import type { AppConfig, ManifestData } from '../types';

interface ConfigViewProps {
  config: AppConfig;
  manifest: ManifestData | null;
  onSaved: () => void;
  onOpenSync: (autoRun?: boolean) => void;
  onOpenWizard: () => void;
}

export function ConfigView({ config, manifest, onSaved, onOpenSync, onOpenWizard }: ConfigViewProps) {
  const initialCfgText = JSON.stringify(config.raw_config || config, null, 2);
  const initialIgText = config.ignore_text || '';

  const [savedCfgText, setSavedCfgText] = useState(initialCfgText);
  const [savedIgText, setSavedIgText] = useState(initialIgText);
  const [configText, setConfigText] = useState(initialCfgText);
  const [ignoreText, setIgnoreText] = useState(initialIgText);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showSyncToast, setShowSyncToast] = useState(false);

  useEffect(() => {
    const c = JSON.stringify(config.raw_config || config, null, 2);
    const i = config.ignore_text || '';
    setSavedCfgText(c);
    setSavedIgText(i);
    setConfigText(c);
    setIgnoreText(i);
  }, [config]);

  const isDirty = configText !== savedCfgText || ignoreText !== savedIgText;
  const readOnly = Boolean(config.static_mode);

  async function handleSaveAll(thenSync = false) {
    if (readOnly) return;
    setSaving(true);
    setErrorMsg(null);
    try {
      const parsed = JSON.parse(configText);
      await saveConfig(parsed);
      const ig = await saveIgnore(ignoreText);
      if (ig.errors.length > 0) {
        setErrorMsg(`Saved config, but .docignore has regex errors: ${ig.errors.join('; ')}`);
      }
      setSavedCfgText(configText);
      setSavedIgText(ignoreText);
      onSaved();
      if (thenSync) {
        setShowSyncToast(false);
        onOpenSync(true);
      } else {
        setShowSyncToast(true);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  const snapCfg = manifest?.config_snapshot;
  const llmStatus = config.llm_status;

  return (
    <div className="relative h-full overflow-y-auto p-6" style={{ background: 'var(--bg)' }}>
      <div className="mx-auto max-w-5xl space-y-6 pb-16">
        {/* Header */}
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="flex items-center gap-2 text-lg font-bold tracking-tight" style={{ color: 'var(--text)' }}>
              <Settings2 className="h-5 w-5" style={{ color: 'var(--accent)' }} />
              Configuration &amp; How Detection Works
            </h1>
            <p className="mt-1 text-xs" style={{ color: 'var(--text-secondary)' }}>
              {readOnly
                ? 'Viewing a read-only deployed snapshot bundle. Clone locally to edit config and run new syncs.'
                : 'Each snapshot freezes its config at sync time. Editing here applies to future syncs.'}
            </p>
          </div>

          <div className="flex items-center gap-2">
            {!readOnly && (
              <button
                type="button"
                onClick={onOpenWizard}
                className="cm-btn inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium"
              >
                <Wand2 className="h-3.5 w-3.5" /> Setup Wizard
              </button>
            )}

            {!readOnly && isDirty ? (
              <>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => {
                    setConfigText(savedCfgText);
                    setIgnoreText(savedIgText);
                    setErrorMsg(null);
                  }}
                  className="cm-btn rounded-md px-3 py-1.5 text-xs"
                >
                  Discard
                </button>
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
              </>
            ) : (
              !readOnly && (
                <span
                  className="inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 font-mono-code text-[11px]"
                  style={{ background: 'var(--teal-soft)', color: 'var(--teal)', border: '1px solid var(--teal-border)' }}
                >
                  <Check className="h-3 w-3" /> Up to date
                </span>
              )
            )}
          </div>
        </div>

        {/* AI Credentials Status Banner */}
        {llmStatus && (
          <div
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg p-3 text-xs"
            style={
              llmStatus.configured
                ? { background: 'var(--teal-soft)', border: '1px solid var(--teal-border)', color: 'var(--teal)' }
                : { background: 'var(--high-soft)', border: '1px solid var(--high-border)', color: 'var(--high)' }
            }
          >
            <div className="flex items-center gap-2">
              {llmStatus.configured ? <Check className="h-4 w-4 shrink-0" /> : <AlertTriangle className="h-4 w-4 shrink-0" />}
              <span>
                <strong>AI Guide Credentials:</strong>{' '}
                {llmStatus.configured
                  ? `Configured (${llmStatus.provider}:${llmStatus.model} via ${llmStatus.api_key_env})`
                  : llmStatus.message}
              </span>
            </div>
          </div>
        )}

        {errorMsg && (
          <div
            className="flex items-center gap-2 rounded-lg p-3 text-xs"
            style={{ background: 'var(--critical-soft)', border: '1px solid var(--critical-border)', color: 'var(--critical)' }}
          >
            <Info className="h-4 w-4 shrink-0" />
            {errorMsg}
          </div>
        )}

        {/* Explainer Cards */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div className="cm-card rounded-xl p-4 space-y-1.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold" style={{ color: 'var(--critical)' }}>
              <Zap className="h-3.5 w-3.5" /> Entry Points
            </div>
            <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              Detected automatically via <code>entry_point_decorators</code> (e.g. <code>app.post</code>, <code>router.get</code>). Add any custom decorator to surface new roots in the Call Tree.
            </p>
          </div>

          <div className="cm-card rounded-xl p-4 space-y-1.5">
            <div className="text-xs font-semibold" style={{ color: 'var(--accent)' }}>
              Layers &amp; @meta Precedence
            </div>
            <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              <strong>1. explicit</strong> (<code>@meta</code> in source) overrides all.<br />
              <strong>2. rule</strong> (<code>layer_rules</code> regex or decorator).<br />
              <strong>3. default</strong> fallback in <code>config.json</code>.
            </p>
          </div>

          <div className="cm-card rounded-xl p-4 space-y-1.5">
            <div className="text-xs font-semibold" style={{ color: 'var(--teal)' }}>
              .docignore vs Scan Profiles
            </div>
            <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              <code>.docignore</code> permanently skips noise (venvs, caches). <strong>Profiles</strong> temporarily narrow focus without touching <code>.docignore</code>.
            </p>
          </div>
        </div>

        {/* Active Snapshot Frozen Rules */}
        {manifest && (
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
        )}

        {/* Live Editable Editors */}
        {!readOnly && (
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
        )}
      </div>

      {/* Bottom-Right Toast after Save */}
      {showSyncToast && (
        <div
          className="cm-pop fixed bottom-5 right-5 z-50 w-96 max-w-[calc(100vw-2rem)] rounded-xl p-4 space-y-3"
          style={{ borderLeft: '3px solid var(--accent)' }}
        >
          <div className="flex items-start justify-between gap-2">
            <div className="space-y-0.5">
              <div className="text-xs font-semibold" style={{ color: 'var(--text)' }}>
                Config saved
              </div>
              <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                Some changes won&apos;t reflect in the current snapshot. Run a new sync to see everything update as expected.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowSyncToast(false)}
              className="rounded p-0.5 hover:bg-[var(--surface-hover)]"
              style={{ color: 'var(--text-muted)' }}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowSyncToast(false)}
              className="cm-btn rounded-md px-2.5 py-1 text-[11px]"
            >
              Later
            </button>
            <button
              type="button"
              onClick={() => {
                setShowSyncToast(false);
                onOpenSync(true);
              }}
              className="cm-btn-accent inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-[11px]"
            >
              <RefreshCw className="h-3 w-3" /> Sync Now
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
