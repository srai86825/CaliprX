import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  FolderSearch,
  Loader2,
  Plus,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { checkTargetPath, saveConfig } from '../api';
import type { CheckPathResult } from '../types';

interface SetupWizardProps {
  initialPath?: string;
  initialName?: string;
  onComplete: (shouldSync: boolean) => void;
  onCancel?: () => void;
}

const DEFAULT_DECORATORS = ['app.get', 'app.post', 'app.put', 'app.delete', 'app.patch', 'router.get', 'router.post'];
const DEFAULT_IGNORE_DIRS = ['__pycache__', '.venv', 'venv', 'node_modules', '.git', 'dist', 'build', 'tests', 'examples'];

export function SetupWizard({ initialPath = '', initialName = '', onComplete, onCancel }: SetupWizardProps) {
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [importMode, setImportMode] = useState(false);
  const [importJson, setImportJson] = useState('');

  // Step 1: Project
  const [targetPath, setTargetPath] = useState(initialPath);
  const [projectName, setProjectName] = useState(initialName);
  const [pathInfo, setPathInfo] = useState<CheckPathResult | null>(null);
  const [checkingPath, setCheckingPath] = useState(false);

  // Step 2: Scope & Ignore
  const [ignoredDirs, setIgnoredDirs] = useState<string[]>(DEFAULT_IGNORE_DIRS);
  const [customIgnore, setCustomIgnore] = useState('');
  const [coreIncludeDirs, setCoreIncludeDirs] = useState<string[]>([]);
  const [coreIncludeFiles, setCoreIncludeFiles] = useState<string[]>([]);

  // Step 3: Entry points & Layers
  const [decorators, setDecorators] = useState<string[]>(DEFAULT_DECORATORS);
  const [newDecorator, setNewDecorator] = useState('');
  const [layerRules, setLayerRules] = useState<{ pattern: string; layer: string }[]>([
    { pattern: '^api/', layer: 'api' },
    { pattern: '^src/', layer: 'core' },
  ]);

  // Step 4: Optional AI Guide
  const [provider, setProvider] = useState<'none' | 'openai' | 'azure_openai' | 'gemini' | 'deepseek'>('none');
  const [model, setModel] = useState('');
  const [apiKeyEnv, setApiKeyEnv] = useState('');
  const [baseUrlEnv, setBaseUrlEnv] = useState('');
  const [envFile, setEnvFile] = useState('.env');

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function runPathCheck(pathToCheck: string): Promise<CheckPathResult | null> {
    if (!pathToCheck.trim()) return null;
    setCheckingPath(true);
    setError(null);
    try {
      const res = await checkTargetPath(pathToCheck);
      setPathInfo(res);
      if (res.exists) {
        if (!projectName && res.suggested_name) setProjectName(res.suggested_name);
        if (res.has_dotenv) setEnvFile(`${res.resolved_path}/.env`);
      }
      return res;
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      return null;
    } finally {
      setCheckingPath(false);
    }
  }

  async function handleValidatePath() {
    await runPathCheck(targetPath);
  }

  // Auto-scan the pre-filled cwd path on open so Step 2 & Step 3 always show real folders, files & decorators!
  useEffect(() => {
    if (initialPath.trim() && !pathInfo) {
      void runPathCheck(initialPath);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function applyProviderPreset(next: typeof provider) {
    setProvider(next);
    if (next === 'openai') {
      setModel('gpt-4o-mini');
      setApiKeyEnv('OPENAI_API_KEY');
      setBaseUrlEnv('');
    } else if (next === 'azure_openai') {
      setModel('DeepSeek-V4-Flash');
      setApiKeyEnv('AZURE_OPENAI_API_KEY');
      setBaseUrlEnv('AZURE_OPENAI_ENDPOINT');
    } else if (next === 'gemini') {
      setModel('gemini-2.5-flash');
      setApiKeyEnv('GOOGLE_API_KEY');
      setBaseUrlEnv('');
    } else if (next === 'deepseek') {
      setModel('deepseek-chat');
      setApiKeyEnv('DEEPSEEK_API_KEY');
      setBaseUrlEnv('');
    }
  }

  function buildFinalConfig() {
    const cleanPath = (pathInfo?.resolved_path || targetPath).trim();
    const escapeRx = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const includePatterns = [
      ...coreIncludeDirs.map((d) => `^${escapeRx(d.replace(/^\/+|\/+$/g, ''))}/`),
      ...coreIncludeFiles.map((f) => `^${escapeRx(f)}$`),
    ];
    const coreLabelItems = [...coreIncludeDirs.map((d) => `${d}/`), ...coreIncludeFiles];
    const coreProfile =
      includePatterns.length > 0
        ? {
            label: 'Core Modules Only',
            description: `Focuses on ${coreLabelItems.join(', ')} and treats other modules as external boundaries.`,
            include_patterns: includePatterns,
            exclude_patterns: [],
          }
        : null;

    const profiles: Record<string, unknown> = {};
    if (coreProfile) profiles['core-only'] = coreProfile;
    profiles['full-repo'] = {
      label: 'Full Repository',
      description: 'Scans all non-.docignore Python files across the repository.',
      include_patterns: [],
      exclude_patterns: [],
    };

    const config: Record<string, unknown> = {
      name: projectName.trim() || 'my-project',
      language: 'python',
      target_path: cleanPath,
      ignore_file: '.docignore',
      data_dir: 'data',
      default_profile: coreProfile ? 'core-only' : 'full-repo',
      profiles,
      layer_rules: layerRules.filter((r) => r.pattern.trim() && r.layer.trim()),
      folder_descriptions: {},
      entry_point_decorators: decorators,
      defaults: {
        priority: 'normal',
        role: 'helper',
        layer: 'unassigned',
        tags: [],
        skip_children: false,
      },
    };

    if (provider !== 'none') {
      const llm: Record<string, string> = {
        provider,
        model: model.trim(),
        api_key_env: apiKeyEnv.trim(),
      };
      if (baseUrlEnv.trim()) llm.base_url_env = baseUrlEnv.trim();
      if (envFile.trim()) llm.env_file = envFile.trim();
      config.llm = llm;
    }

    const escaped = ignoredDirs.map((d) => d.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    const ignoreLines = [
      '# .docignore — Regex patterns skipped by CaliprX scans.',
      escaped.length ? `(^|/)(${escaped.join('|')})/` : '',
      '\\.pyc$',
      '^caliprx/',
      '^repo_dynamic_documentation/',
      ...customIgnore.split('\n').map((l) => l.trim()).filter(Boolean),
    ].filter(Boolean);

    return { config, ignoreText: ignoreLines.join('\n') + '\n' };
  }

  async function handleFinish(runSync: boolean) {
    setSaving(true);
    setError(null);
    try {
      if (importMode) {
        const parsed = JSON.parse(importJson);
        await saveConfig(parsed);
      } else {
        const { config, ignoreText } = buildFinalConfig();
        if (!config.target_path) throw new Error('Target repository path is required.');
        await saveConfig(config, ignoreText);
      }
      onComplete(runSync);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'var(--bg)' }}>
      <div className="cm-card w-full max-w-2xl max-h-[92vh] flex flex-col rounded-2xl overflow-hidden">
        {/* Header */}
        <div
          className="flex items-center justify-between px-6 py-4"
          style={{ borderBottom: '1px solid var(--border)' }}
        >
          <div className="flex items-center gap-3">
            <img
              src="/caliprx-logo.png"
              alt="CaliprX logo"
              className="h-8 w-8 rounded-full object-cover shrink-0"
              style={{ boxShadow: '0 0 0 1px var(--border-strong)' }}
            />
            <div>
              <h1 className="text-sm font-bold" style={{ color: 'var(--text)' }}>
                Set up CaliprX
              </h1>
              <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                {importMode ? 'Import an existing config.json' : `Step ${step} of 4 — Configure your repository without writing JSON`}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setImportMode((v) => !v)}
              className="cm-btn inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px]"
            >
              <Upload className="h-3 w-3" />
              {importMode ? 'Use Wizard' : 'Import JSON'}
            </button>
            {onCancel && (
              <button type="button" onClick={onCancel} className="rounded p-1 hover:bg-[var(--surface-hover)]" style={{ color: 'var(--text-muted)' }}>
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>

        {/* Step Progress */}
        {!importMode && (
          <div className="grid grid-cols-4 gap-1 px-6 pt-3">
            {[1, 2, 3, 4].map((s) => (
              <div
                key={s}
                className="h-1 rounded-full transition"
                style={{ background: s <= step ? 'var(--accent)' : 'var(--surface-sunk)' }}
              />
            ))}
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {importMode ? (
            <div className="space-y-2">
              <label htmlFor="wizard-import-json" className="text-xs font-semibold" style={{ color: 'var(--text)' }}>
                Paste existing config.json
              </label>
              <textarea
                id="wizard-import-json"
                value={importJson}
                onChange={(e) => setImportJson(e.target.value)}
                placeholder={'{\n  "name": "my-project",\n  "language": "python",\n  "target_path": "/abs/path/to/repo"\n}'}
                className="code-dark-scroll w-full min-h-[260px] rounded-lg p-3 font-mono-code text-xs"
                style={{ background: 'var(--code-bg)', color: 'var(--code-text)', border: '1px solid var(--border)' }}
              />
            </div>
          ) : step === 1 ? (
            <div className="space-y-4">
              <div>
                <label htmlFor="wizard-target-path" className="text-xs font-semibold" style={{ color: 'var(--text)' }}>
                  Repository Path (absolute path on disk)
                </label>
                <div className="mt-1.5 flex gap-2">
                  <input
                    id="wizard-target-path"
                    name="targetPath"
                    type="text"
                    value={targetPath}
                    onChange={(e) => {
                      setTargetPath(e.target.value);
                      setPathInfo(null);
                    }}
                    placeholder="/path/to/your/python-repo"
                    className="cm-input flex-1 rounded-md px-3 py-2 text-xs font-mono-code"
                  />
                  <button
                    type="button"
                    disabled={checkingPath || !targetPath.trim()}
                    onClick={handleValidatePath}
                    className="cm-btn inline-flex items-center gap-1.5 rounded-md px-3 py-2 text-xs font-medium"
                  >
                    {checkingPath ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FolderSearch className="h-3.5 w-3.5" />}
                    Check
                  </button>
                </div>
                {pathInfo && (
                  <div
                    className="mt-2 rounded-lg p-3 text-xs"
                    style={
                      pathInfo.exists
                        ? { background: 'var(--teal-soft)', border: '1px solid var(--teal-border)', color: 'var(--teal)' }
                        : { background: 'var(--critical-soft)', border: '1px solid var(--critical-border)', color: 'var(--critical)' }
                    }
                  >
                    {pathInfo.exists ? (
                      <div className="flex items-start gap-2">
                        <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
                        <div>
                          Found <strong>{pathInfo.py_files}</strong> Python files across {pathInfo.top_dirs?.length ?? 0} top-level directories
                          {pathInfo.has_dotenv ? ' · detected .env file' : ''}.
                        </div>
                      </div>
                    ) : (
                      pathInfo.error
                    )}
                  </div>
                )}
              </div>

              <div>
                <label htmlFor="wizard-project-name" className="text-xs font-semibold" style={{ color: 'var(--text)' }}>
                  Project Display Name
                </label>
                <input
                  id="wizard-project-name"
                  name="projectName"
                  type="text"
                  value={projectName}
                  onChange={(e) => setProjectName(e.target.value)}
                  placeholder="my-awesome-service"
                  className="cm-input mt-1.5 w-full rounded-md px-3 py-2 text-xs"
                />
              </div>

              <div className="rounded-lg p-3 text-[11px]" style={{ background: 'var(--surface-sunk)', border: '1px solid var(--border)', color: 'var(--text-secondary)' }}>
                Language: <strong className="font-mono-code">python</strong> (AST parser built in; additional language adapters live under <code>scanner/adapters/</code>).
              </div>
            </div>
          ) : step === 2 ? (
            <div className="space-y-5">
              <div>
                <div className="text-xs font-semibold" style={{ color: 'var(--text)' }}>
                  Directories to always ignore (<code>.docignore</code>)
                </div>
                <p className="text-[11px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
                  Toggle directories you never want scanned or validated.
                </p>
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  {Array.from(new Set([...DEFAULT_IGNORE_DIRS, ...(pathInfo?.top_dirs || [])])).map((d) => {
                    const active = ignoredDirs.includes(d);
                    return (
                      <button
                        key={d}
                        type="button"
                        onClick={() =>
                          setIgnoredDirs((prev) =>
                            prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d],
                          )
                        }
                        style={
                          active
                            ? { background: 'var(--accent-soft)', borderColor: 'var(--accent-border)', color: 'var(--accent)' }
                            : { background: 'var(--surface-sunk)', borderColor: 'var(--border)', color: 'var(--text-secondary)' }
                        }
                        className="rounded-md border px-2.5 py-1 font-mono-code text-[11px]"
                      >
                        {active ? '✕ ' : ''}{d}
                      </button>
                    );
                  })}
                </div>
              </div>

              {((pathInfo?.top_dirs?.length ?? 0) > 0 || (pathInfo?.top_files?.length ?? 0) > 0) && (
                <div>
                  <div className="text-xs font-semibold" style={{ color: 'var(--text)' }}>
                    Optional: Create a focused "core-only" scan profile
                  </div>
                  <p className="text-[11px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
                    Pick the folders or root Python files that hold your core code. Everything else stays available under <code>full-repo</code>!
                  </p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {(pathInfo?.top_dirs || []).map((d) => {
                      const active = coreIncludeDirs.includes(d);
                      return (
                        <button
                          key={`dir-${d}`}
                          type="button"
                          onClick={() =>
                            setCoreIncludeDirs((prev) =>
                              prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d],
                            )
                          }
                          style={
                            active
                              ? { background: 'var(--teal-soft)', borderColor: 'var(--teal-border)', color: 'var(--teal)' }
                              : { background: 'var(--surface-sunk)', borderColor: 'var(--border)', color: 'var(--text-secondary)' }
                          }
                          className="rounded-md border px-2.5 py-1 font-mono-code text-[11px]"
                        >
                          {active ? '✓ ' : '+ '}{d}/
                        </button>
                      );
                    })}
                    {(pathInfo?.top_files || []).map((f) => {
                      const active = coreIncludeFiles.includes(f);
                      return (
                        <button
                          key={`file-${f}`}
                          type="button"
                          onClick={() =>
                            setCoreIncludeFiles((prev) =>
                              prev.includes(f) ? prev.filter((x) => x !== f) : [...prev, f],
                            )
                          }
                          style={
                            active
                              ? { background: 'var(--teal-soft)', borderColor: 'var(--teal-border)', color: 'var(--teal)' }
                              : { background: 'var(--surface-sunk)', borderColor: 'var(--border)', color: 'var(--text-secondary)' }
                          }
                          className="rounded-md border px-2.5 py-1 font-mono-code text-[11px]"
                        >
                          {active ? '✓ ' : '+ '}{f}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div>
                <label htmlFor="wizard-custom-ignore" className="text-xs font-semibold" style={{ color: 'var(--text)' }}>
                  Extra ignore regex lines (optional)
                </label>
                <textarea
                  id="wizard-custom-ignore"
                  value={customIgnore}
                  onChange={(e) => setCustomIgnore(e.target.value)}
                  placeholder="^scripts/\n\.generated\.py$"
                  rows={3}
                  className="cm-input mt-1.5 w-full rounded-md p-2.5 font-mono-code text-xs"
                />
              </div>
            </div>
          ) : step === 3 ? (
            <div className="space-y-5">
              <div>
                <div className="text-xs font-semibold" style={{ color: 'var(--text)' }}>
                  Entry-point decorators
                </div>
                <p className="text-[11px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
                  Functions decorated with any of these automatically appear as roots in the Call Tree sidebar.
                </p>
                {pathInfo?.detected_decorators && pathInfo.detected_decorators.length > 0 && (
                  <div className="mt-3">
                    <div className="text-[10px] font-semibold uppercase tracking-wider mb-1.5" style={{ color: 'var(--teal)' }}>
                      Detected in your repository (click to toggle)
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {pathInfo.detected_decorators.map(({ name, count }) => {
                        const active = decorators.includes(name);
                        return (
                          <button
                            key={`det-${name}`}
                            type="button"
                            onClick={() =>
                              setDecorators((prev) =>
                                prev.includes(name) ? prev.filter((x) => x !== name) : [...prev, name],
                              )
                            }
                            style={
                              active
                                ? { background: 'var(--critical-soft)', borderColor: 'var(--critical-border)', color: 'var(--critical)' }
                                : { background: 'var(--surface-sunk)', borderColor: 'var(--border)', color: 'var(--text-secondary)' }
                            }
                            className="inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono-code text-[11px]"
                          >
                            {active ? '✓ ' : '+ '}@{name}
                            <span className="opacity-60 text-[10px]">({count})</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
                <div className="mt-3 text-[10px] font-semibold uppercase tracking-wider mb-1.5" style={{ color: 'var(--text-muted)' }}>
                  Selected entry-point decorators ({decorators.length})
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {decorators.map((d) => (
                    <span
                      key={d}
                      className="inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono-code text-[11px]"
                      style={{ background: 'var(--critical-soft)', borderColor: 'var(--critical-border)', color: 'var(--critical)' }}
                    >
                      @{d}
                      <button
                        type="button"
                        onClick={() => setDecorators((prev) => prev.filter((x) => x !== d))}
                        className="hover:opacity-70"
                      >
                        <X className="h-2.5 w-2.5" />
                      </button>
                    </span>
                  ))}
                </div>
                <div className="mt-2 flex gap-2">
                  <input
                    id="wizard-new-dec"
                    type="text"
                    value={newDecorator}
                    onChange={(e) => setNewDecorator(e.target.value)}
                    placeholder="e.g. celery.task or click.command"
                    className="cm-input flex-1 rounded-md px-2.5 py-1.5 font-mono-code text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const clean = newDecorator.trim().replace(/^@/, '');
                      if (clean && !decorators.includes(clean)) {
                        setDecorators((p) => [...p, clean]);
                        setNewDecorator('');
                      }
                    }}
                    className="cm-btn inline-flex items-center gap-1 rounded-md px-3 py-1.5 text-xs"
                  >
                    <Plus className="h-3 w-3" /> Add
                  </button>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between">
                  <div className="text-xs font-semibold" style={{ color: 'var(--text)' }}>
                    Layer rules (path regex → layer name)
                  </div>
                  <button
                    type="button"
                    onClick={() => setLayerRules((p) => [...p, { pattern: '', layer: '' }])}
                    className="cm-btn inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px]"
                  >
                    <Plus className="h-3 w-3" /> Add rule
                  </button>
                </div>
                <div className="mt-2 space-y-1.5">
                  {layerRules.map((r, idx) => (
                    <div key={idx} className="flex items-center gap-2">
                      <input
                        type="text"
                        value={r.pattern}
                        onChange={(e) =>
                          setLayerRules((prev) => prev.map((x, i) => (i === idx ? { ...x, pattern: e.target.value } : x)))
                        }
                        placeholder="^api/"
                        className="cm-input flex-1 rounded-md px-2.5 py-1.5 font-mono-code text-xs"
                      />
                      <span className="font-mono-code text-xs" style={{ color: 'var(--text-muted)' }}>→</span>
                      <input
                        type="text"
                        value={r.layer}
                        onChange={(e) =>
                          setLayerRules((prev) => prev.map((x, i) => (i === idx ? { ...x, layer: e.target.value } : x)))
                        }
                        placeholder="api"
                        className="cm-input w-36 rounded-md px-2.5 py-1.5 font-mono-code text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => setLayerRules((prev) => prev.filter((_, i) => i !== idx))}
                        className="rounded p-1 hover:bg-[var(--surface-hover)]"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div>
                <div className="flex items-center gap-1.5 text-xs font-semibold" style={{ color: 'var(--text)' }}>
                  <Sparkles className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />
                  Optional: AI Provider for Architecture Guide Generation
                </div>
                <p className="text-[11px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
                  We only store the <strong>environment variable name</strong> in <code>config.json</code> — never your API key!
                </p>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {([
                  ['none', 'Skip for now'],
                  ['openai', 'OpenAI'],
                  ['azure_openai', 'Azure Foundry'],
                  ['gemini', 'Gemini'],
                  ['deepseek', 'DeepSeek API'],
                ] as const).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => applyProviderPreset(key)}
                    style={
                      provider === key
                        ? { background: 'var(--accent-soft)', borderColor: 'var(--accent-border)', color: 'var(--accent)' }
                        : { background: 'var(--surface-sunk)', borderColor: 'var(--border)', color: 'var(--text-secondary)' }
                    }
                    className="rounded-lg border px-3 py-2 text-xs font-medium text-left"
                  >
                    {label}
                  </button>
                ))}
              </div>

              {provider !== 'none' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <div>
                    <label className="text-[11px] font-medium" style={{ color: 'var(--text-secondary)' }}>Model Name</label>
                    <input type="text" value={model} onChange={(e) => setModel(e.target.value)} className="cm-input mt-1 w-full rounded-md px-2.5 py-1.5 font-mono-code text-xs" />
                  </div>
                  <div>
                    <label className="text-[11px] font-medium" style={{ color: 'var(--text-secondary)' }}>API Key Env Var</label>
                    <input type="text" value={apiKeyEnv} onChange={(e) => setApiKeyEnv(e.target.value)} className="cm-input mt-1 w-full rounded-md px-2.5 py-1.5 font-mono-code text-xs" />
                  </div>
                  {provider === 'azure_openai' && (
                    <div>
                      <label className="text-[11px] font-medium" style={{ color: 'var(--text-secondary)' }}>Endpoint Env Var</label>
                      <input type="text" value={baseUrlEnv} onChange={(e) => setBaseUrlEnv(e.target.value)} className="cm-input mt-1 w-full rounded-md px-2.5 py-1.5 font-mono-code text-xs" />
                    </div>
                  )}
                  <div>
                    <label className="text-[11px] font-medium" style={{ color: 'var(--text-secondary)' }}>.env File Path</label>
                    <input type="text" value={envFile} onChange={(e) => setEnvFile(e.target.value)} className="cm-input mt-1 w-full rounded-md px-2.5 py-1.5 font-mono-code text-xs" />
                  </div>
                </div>
              )}
            </div>
          )}

          {error && (
            <div
              className="rounded-lg p-3 text-xs"
              style={{ background: 'var(--critical-soft)', border: '1px solid var(--critical-border)', color: 'var(--critical)' }}
            >
              {error}
            </div>
          )}
        </div>

        {/* Footer */}
        <div
          className="flex items-center justify-between px-6 py-3.5"
          style={{ borderTop: '1px solid var(--border)', background: 'var(--surface-sunk)' }}
        >
          {!importMode && step > 1 ? (
            <button
              type="button"
              onClick={() => setStep((s) => (s - 1) as 1 | 2 | 3 | 4)}
              className="cm-btn inline-flex items-center gap-1 rounded-md px-3 py-1.5 text-xs"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> Back
            </button>
          ) : (
            <span />
          )}

          <div className="flex items-center gap-2">
            {!importMode && step < 4 ? (
              <button
                type="button"
                disabled={(step === 1 && !targetPath.trim()) || checkingPath}
                onClick={async () => {
                  if (step === 1 && !pathInfo) {
                    const res = await runPathCheck(targetPath);
                    if (!res?.exists) return;
                  }
                  setStep((s) => (s + 1) as 1 | 2 | 3 | 4);
                }}
                className="cm-btn-accent inline-flex items-center gap-1 rounded-md px-4 py-1.5 text-xs"
              >
                {checkingPath ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                Next <ArrowRight className="h-3.5 w-3.5" />
              </button>
            ) : (
              <>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => handleFinish(false)}
                  className="cm-btn rounded-md px-3 py-1.5 text-xs font-medium"
                >
                  Save Only
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => handleFinish(true)}
                  className="cm-btn-accent inline-flex items-center gap-1.5 rounded-md px-4 py-1.5 text-xs"
                >
                  {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                  Save &amp; Run First Sync
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
