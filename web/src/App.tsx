import { useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, Check, FolderTree, GitBranch, Link2, Loader2, Moon, RefreshCw, Rocket, Settings2, ShieldCheck, Sun } from 'lucide-react';
import { getConfig, getVersions, loadSnapshot } from './api';
import { buildAdjacencyIndex, type CallTreeQuery } from './lib/filterGraph';
import { buildRouteUrl, DEFAULT_ROUTE, parseRoute, pushRoute, type RouteState } from './lib/urlState';
import type { AppConfig, FileTreeNode, SnapshotBundle, VersionIndex, VersionSummary } from './types';
import { FileTreePanel } from './components/FileTreePanel';
import { FileDetailView } from './components/FileDetailView';
import { CallTreeExplorer } from './components/CallTreeExplorer';
import { ValidationView } from './components/ValidationView';
import { VersionPicker } from './components/VersionPicker';
import { SyncModal } from './components/SyncModal';
import { FilePreviewModal } from './components/FilePreviewModal';
import { DefinitionDrawer } from './components/DefinitionDrawer';
import { GuideView } from './components/GuideView';
import { ConfigView } from './components/ConfigView';
import { SetupWizard } from './components/SetupWizard';
import { DeployModal } from './components/DeployModal';

type ThemeMode = 'light' | 'dark';

function readInitialTheme(): ThemeMode {
  const attr = document.documentElement.getAttribute('data-theme');
  return attr === 'dark' ? 'dark' : 'light';
}

function findFolderNode(node: FileTreeNode, path: string): FileTreeNode | null {
  if (node.type === 'folder' && node.path === path) return node;
  for (const child of node.children ?? []) {
    if (child.type === 'folder') {
      const hit = findFolderNode(child, path);
      if (hit) return hit;
    }
  }
  return null;
}

export function App() {
  const [theme, setTheme] = useState<ThemeMode>(readInitialTheme);
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [versionIndex, setVersionIndex] = useState<VersionIndex>({ latest_id: null, latest_uuid: null, versions: [] });
  const [route, setRoute] = useState<RouteState>(() => parseRoute(window.location.pathname, window.location.search));
  const [snapshot, setSnapshot] = useState<SnapshotBundle | null>(null);
  const [loadedUuid, setLoadedUuid] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);

  const [syncOpen, setSyncOpen] = useState(false);
  const [syncAutoRun, setSyncAutoRun] = useState(false);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [deployOpen, setDeployOpen] = useState(false);
  const [statsHover, setStatsHover] = useState(false);
  const [previewFilePath, setPreviewFilePath] = useState<string | null>(null);
  const [defSymbolId, setDefSymbolId] = useState<string | null>(null);
  const [selectedFolder, setSelectedFolder] = useState<FileTreeNode | null>(null);
  const bootedRef = useRef(false);

  // Sync theme attribute + localStorage
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      localStorage.setItem('caliprx-theme', theme);
    } catch {
      // ignore
    }
  }, [theme]);

  // Listen to browser back/forward navigation
  useEffect(() => {
    function onPop() {
      setRoute(parseRoute(window.location.pathname, window.location.search));
    }
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  // Helper to update route state & push/replace URL
  function updateRoute(patch: Partial<RouteState>, replace = false) {
    setRoute((prev) => {
      const next = { ...prev, ...patch };
      pushRoute(next, replace);
      return next;
    });
  }

  // Initial boot: fetch config + version list
  useEffect(() => {
    if (bootedRef.current) return;
    bootedRef.current = true;
    let cancelled = false;
    async function boot() {
      try {
        // Resolve config FIRST so static-mode detection completes before calling getVersions()
        const cfg = await getConfig();
        if (cancelled) return;
        const idx = await getVersions();
        if (cancelled) return;
        setConfig(cfg);
        setVersionIndex(idx);
        if (cfg.needs_setup) {
          setWizardOpen(true);
          setLoading(false);
          return;
        }
        const latestRef = idx.latest_uuid || idx.latest_id || idx.versions[0]?.uuid || idx.versions[0]?.id || null;
        const parsed = parseRoute(window.location.pathname, window.location.search);
        const resolvedUuid =
          parsed.syncUuid && parsed.syncUuid !== 'latest'
            ? (idx.versions.find((v) => v.uuid === parsed.syncUuid || v.id === parsed.syncUuid)?.uuid || parsed.syncUuid)
            : latestRef;
        if (resolvedUuid) {
          const nextRoute: RouteState = { ...parsed, syncUuid: resolvedUuid };
          setRoute(nextRoute);
          pushRoute(nextRoute, true);
        } else {
          setLoading(false);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : String(err));
          setLoading(false);
        }
      }
    }
    boot();
    return () => {
      cancelled = true;
    };
  }, []);

  // Fetch snapshot whenever route.syncUuid changes (wait until config detects live vs static mode)
  useEffect(() => {
    if (!config || !route.syncUuid || route.syncUuid === loadedUuid) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    loadSnapshot(route.syncUuid)
      .then((bundle) => {
        if (cancelled) return;
        setSnapshot(bundle);
        setLoadedUuid(route.syncUuid);
        setRoute((prev) => {
          const next = { ...prev };
          if (!next.root || !bundle.graph.symbols[next.root]) {
            next.root = bundle.entrypoints[0]?.id ?? Object.keys(bundle.graph.symbols)[0] ?? null;
          }
          if (!next.path) {
            next.path = Object.keys(bundle.graph.files)[0] ?? null;
          }
          pushRoute(next, true);
          return next;
        });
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
  }, [config, route.syncUuid, loadedUuid]);

  const adj = useMemo(() => (snapshot ? buildAdjacencyIndex(snapshot.graph) : null), [snapshot]);

  const callQuery: CallTreeQuery = useMemo(
    () => ({
      minPriority: route.minPriority,
      search: route.q,
      role: route.role,
      layer: route.layer,
      tag: route.tag,
      showExternal: route.ext,
      maxDepth: route.depth,
    }),
    [route.minPriority, route.q, route.role, route.layer, route.tag, route.ext, route.depth],
  );

  function handleQueryChange(patch: Partial<CallTreeQuery>) {
    updateRoute({
      ...(patch.minPriority !== undefined ? { minPriority: patch.minPriority } : {}),
      ...(patch.search !== undefined ? { q: patch.search } : {}),
      ...(patch.role !== undefined ? { role: patch.role } : {}),
      ...(patch.layer !== undefined ? { layer: patch.layer } : {}),
      ...(patch.tag !== undefined ? { tag: patch.tag } : {}),
      ...(patch.showExternal !== undefined ? { ext: patch.showExternal } : {}),
      ...(patch.maxDepth !== undefined ? { depth: patch.maxDepth } : {}),
    });
  }

  function handleResetQuery() {
    updateRoute({
      minPriority: DEFAULT_ROUTE.minPriority,
      q: '',
      role: 'all',
      layer: 'all',
      tag: '',
      ext: false,
      depth: DEFAULT_ROUTE.depth,
    });
  }

  function handleRenamed(updated: VersionSummary) {
    setVersionIndex((prev) => ({
      ...prev,
      versions: prev.versions.map((v) => (v.id === updated.id ? updated : v)),
    }));
  }

  function buildFileDetailUrl(filePath: string): string {
    return buildRouteUrl({
      ...DEFAULT_ROUTE,
      syncUuid: route.syncUuid,
      tab: 'files',
      path: filePath,
    });
  }

  function buildSymbolShareUrl(rootId: string, focusId: string | null): string {
    return buildRouteUrl({
      ...route,
      tab: 'calls',
      root: rootId,
      focus: focusId,
    });
  }

  async function copyCurrentUrl() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 1600);
    } catch {
      // ignore
    }
  }

  if (loading && !snapshot) {
    return (
      <div className="flex h-screen items-center justify-center" style={{ background: 'var(--bg)', color: 'var(--text-secondary)' }}>
        <Loader2 className="mr-2 h-5 w-5 animate-spin" style={{ color: 'var(--accent)' }} />
        Loading CaliprX...
      </div>
    );
  }

  if (error && !snapshot) {
    return (
      <div className="flex h-screen items-center justify-center p-6" style={{ background: 'var(--bg)' }}>
        <div
          className="max-w-md rounded-xl p-6 text-center space-y-2"
          style={{ background: 'var(--critical-soft)', border: '1px solid var(--critical-border)' }}
        >
          <h1 className="text-sm font-semibold" style={{ color: 'var(--critical)' }}>
            Unable to connect to CaliprX server
          </h1>
          <p className="text-xs font-mono-code" style={{ color: 'var(--text-secondary)' }}>
            {error}
          </p>
        </div>
      </div>
    );
  }

  const activeFile = snapshot && route.path ? snapshot.graph.files[route.path] ?? null : null;
  const activeFolder =
    snapshot && !activeFile && route.path
      ? findFolderNode(snapshot.fileTree, route.path) ?? selectedFolder
      : selectedFolder;
  const previewFile = snapshot && previewFilePath ? snapshot.graph.files[previewFilePath] ?? null : null;
  const defSymbol = snapshot && defSymbolId ? snapshot.graph.symbols[defSymbolId] ?? null : null;
  const latestUuid = versionIndex.latest_uuid || versionIndex.latest_id;

  return (
    <div className="flex h-screen flex-col overflow-hidden" style={{ background: 'var(--bg)', color: 'var(--text)' }}>
      {/* Top Bar — Clean 3-Zone Layout (Brand/Context · Views · Actions) */}
      <header
        className="flex h-12 shrink-0 items-center justify-between gap-3 px-4"
        style={{ background: 'var(--surface)', borderBottom: '1px solid var(--border)' }}
      >
        {/* Zone 1: Brand + Active Snapshot */}
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex items-center gap-2 shrink-0">
            <img
              src="/caliprx-logo.png"
              alt="CaliprX logo"
              className="h-6 w-6 rounded-full object-cover shrink-0"
              style={{ boxShadow: '0 0 0 1px var(--border-strong)' }}
            />
            <span className="font-mono-code text-sm font-bold tracking-tight" style={{ color: 'var(--text)' }}>
              CaliprX
            </span>
          </div>

          <span className="hidden sm:inline text-xs select-none" style={{ color: 'var(--border-strong)' }}>
            /
          </span>

          <VersionPicker
            versions={versionIndex.versions}
            activeUuid={route.syncUuid}
            latestUuid={latestUuid}
            onSelect={(uuid) => updateRoute({ syncUuid: uuid, focus: null })}
            onRenamed={handleRenamed}
          />

          {snapshot && (
            <div
              className="relative hidden 2xl:flex items-center"
              onMouseEnter={() => setStatsHover(true)}
              onMouseLeave={() => setStatsHover(false)}
            >
              <div
                className="flex items-center gap-1.5 rounded-md px-2 py-1 font-mono-code text-[10px] cursor-help transition hover:border-[var(--border-strong)] whitespace-nowrap"
                style={{ background: 'var(--surface-sunk)', border: '1px solid var(--border)', color: 'var(--text-secondary)' }}
              >
                <span>{snapshot.manifest.stats.files} files</span>
                <span style={{ color: 'var(--text-muted)' }}>·</span>
                <span>{snapshot.manifest.stats.symbols.toLocaleString()} syms</span>
                <span style={{ color: 'var(--text-muted)' }}>·</span>
                <span>{snapshot.manifest.stats.edges.toLocaleString()} calls</span>
              </div>

              {statsHover && (
                <div className="cm-pop absolute left-0 top-9 z-50 w-64 rounded-xl p-3 text-left space-y-1.5">
                  <div className="text-[10px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                    Snapshot Metrics
                  </div>
                  <div className="flex justify-between text-xs">
                    <span style={{ color: 'var(--text-secondary)' }}>Project</span>
                    <span className="font-mono-code font-medium" style={{ color: 'var(--text)' }}>
                      {config?.name || snapshot.manifest.repo_name}
                    </span>
                  </div>
                  <div className="flex justify-between text-xs">
                    <span style={{ color: 'var(--text-secondary)' }}>Files scanned</span>
                    <span className="font-mono-code font-semibold" style={{ color: 'var(--text)' }}>
                      {snapshot.manifest.stats.files.toLocaleString()}
                    </span>
                  </div>
                  <div className="flex justify-between text-xs">
                    <span style={{ color: 'var(--text-secondary)' }}>Symbols (defs/classes)</span>
                    <span className="font-mono-code font-semibold" style={{ color: 'var(--text)' }}>
                      {snapshot.manifest.stats.symbols.toLocaleString()}
                    </span>
                  </div>
                  <div className="flex justify-between text-xs">
                    <span style={{ color: 'var(--text-secondary)' }}>Call edges (links)</span>
                    <span className="font-mono-code font-semibold" style={{ color: 'var(--text)' }}>
                      {snapshot.manifest.stats.edges.toLocaleString()}
                    </span>
                  </div>
                  {snapshot.manifest.git.commit && (
                    <div className="flex justify-between text-xs pt-1" style={{ borderTop: '1px solid var(--border)' }}>
                      <span style={{ color: 'var(--text-secondary)' }}>Git commit</span>
                      <span className="font-mono-code" style={{ color: 'var(--accent)' }}>
                        {snapshot.manifest.git.commit}
                      </span>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Zone 2: Segmented Exploration Tabs */}
        <nav
          className="flex items-center gap-0.5 rounded-lg p-0.5 shrink-0"
          style={{ background: 'var(--surface-sunk)', border: '1px solid var(--border)' }}
        >
          {([
            { id: 'calls', label: 'Call Tree', icon: GitBranch },
            { id: 'files', label: 'Files', icon: FolderTree },
            { id: 'guide', label: 'Guide', icon: BookOpen },
            { id: 'validation', label: 'Validate', icon: ShieldCheck },
          ] as const).map(({ id, label, icon: Icon }) => {
            const active = route.tab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => updateRoute({ tab: id })}
                style={
                  active
                    ? { background: 'var(--surface)', color: 'var(--text)', boxShadow: 'var(--shadow-card)' }
                    : { color: 'var(--text-secondary)' }
                }
                className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition hover:text-[var(--text)] whitespace-nowrap"
              >
                <Icon className="h-3.5 w-3.5" style={active ? { color: 'var(--accent)' } : undefined} />
                {label}
                {id === 'validation' && snapshot && (
                  <span
                    className="rounded px-1 py-0.5 font-mono-code text-[9px] leading-none"
                    style={{
                      background: active ? 'var(--accent-soft)' : 'var(--surface)',
                      color: active ? 'var(--accent)' : 'var(--text-muted)',
                    }}
                  >
                    {snapshot.validation.summary.symbol_meta_coverage_pct.toFixed(0)}%
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Grouped Icon Utilities + Primary Sync */}
        <div className="flex items-center gap-2 shrink-0">
          {snapshot && (
            <div
              className="relative flex 2xl:hidden items-center"
              onMouseEnter={() => setStatsHover(true)}
              onMouseLeave={() => setStatsHover(false)}
            >
              <button
                type="button"
                className="cm-btn inline-flex h-8 items-center gap-1 rounded-md px-2 font-mono-code text-[10px] whitespace-nowrap"
                aria-label="Snapshot metrics"
              >
                <span>{snapshot.manifest.stats.files}f</span>
                <span style={{ color: 'var(--text-muted)' }}>·</span>
                <span>{snapshot.manifest.stats.symbols.toLocaleString()}s</span>
              </button>

              {statsHover && (
                <div className="cm-pop absolute right-0 top-9 z-50 w-64 rounded-xl p-3 text-left space-y-1.5">
                  <div className="text-[10px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                    Snapshot Metrics
                  </div>
                  <div className="flex justify-between text-xs">
                    <span style={{ color: 'var(--text-secondary)' }}>Project</span>
                    <span className="font-mono-code font-medium" style={{ color: 'var(--text)' }}>
                      {config?.name || snapshot.manifest.repo_name}
                    </span>
                  </div>
                  <div className="flex justify-between text-xs">
                    <span style={{ color: 'var(--text-secondary)' }}>Files scanned</span>
                    <span className="font-mono-code font-semibold" style={{ color: 'var(--text)' }}>
                      {snapshot.manifest.stats.files.toLocaleString()}
                    </span>
                  </div>
                  <div className="flex justify-between text-xs">
                    <span style={{ color: 'var(--text-secondary)' }}>Symbols (defs/classes)</span>
                    <span className="font-mono-code font-semibold" style={{ color: 'var(--text)' }}>
                      {snapshot.manifest.stats.symbols.toLocaleString()}
                    </span>
                  </div>
                  <div className="flex justify-between text-xs">
                    <span style={{ color: 'var(--text-secondary)' }}>Call edges (links)</span>
                    <span className="font-mono-code font-semibold" style={{ color: 'var(--text)' }}>
                      {snapshot.manifest.stats.edges.toLocaleString()}
                    </span>
                  </div>
                  {snapshot.manifest.git.commit && (
                    <div className="flex justify-between text-xs pt-1" style={{ borderTop: '1px solid var(--border)' }}>
                      <span style={{ color: 'var(--text-secondary)' }}>Git commit</span>
                      <span className="font-mono-code" style={{ color: 'var(--accent)' }}>
                        {snapshot.manifest.git.commit}
                      </span>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Unified Icon Strip (Share · Theme · Config · Deploy) */}
          <div
            className="inline-flex items-center rounded-md overflow-hidden"
            style={{ border: '1px solid var(--border)', background: 'var(--surface)' }}
          >
            <button
              type="button"
              onClick={copyCurrentUrl}
              className="inline-flex h-8 w-8 items-center justify-center transition hover:bg-[var(--surface-hover)]"
              style={{ color: copiedUrl ? 'var(--teal)' : 'var(--text-secondary)' }}
              title="Copy shareable URL for this exact view"
              aria-label="Copy shareable URL"
            >
              {copiedUrl ? <Check className="h-3.5 w-3.5" /> : <Link2 className="h-3.5 w-3.5" />}
            </button>

            <div className="h-4 w-px" style={{ background: 'var(--border)' }} />

            <button
              type="button"
              onClick={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
              className="inline-flex h-8 w-8 items-center justify-center transition hover:bg-[var(--surface-hover)]"
              style={{ color: 'var(--text-secondary)' }}
              title={`Switch to ${theme === 'light' ? 'dark' : 'light'} theme`}
              aria-label="Toggle color theme"
            >
              {theme === 'light' ? <Moon className="h-3.5 w-3.5" /> : <Sun className="h-3.5 w-3.5" />}
            </button>

            {!config?.static_mode && (
              <>
                <div className="h-4 w-px" style={{ background: 'var(--border)' }} />
                <button
                  type="button"
                  onClick={() => updateRoute({ tab: 'config' })}
                  className="inline-flex h-8 w-8 items-center justify-center transition hover:bg-[var(--surface-hover)]"
                  style={
                    route.tab === 'config'
                      ? { background: 'var(--accent-soft)', color: 'var(--accent)' }
                      : { color: 'var(--text-secondary)' }
                  }
                  title="Config, rules & .docignore"
                  aria-label="Open configuration"
                >
                  <Settings2 className="h-3.5 w-3.5" />
                </button>

                <div className="h-4 w-px" style={{ background: 'var(--border)' }} />
                <button
                  type="button"
                  onClick={() => setDeployOpen(true)}
                  className="inline-flex h-8 w-8 items-center justify-center transition hover:bg-[var(--surface-hover)]"
                  style={{ color: 'var(--text-secondary)' }}
                  title="Deploy static snapshot (Vercel / Netlify / Pages)"
                  aria-label="Open deploy dialog"
                >
                  <Rocket className="h-3.5 w-3.5" />
                </button>
              </>
            )}
          </div>

          {config?.static_mode ? (
            <span
              className="rounded-md px-2.5 py-1 font-mono-code text-[10px] font-medium uppercase tracking-wider"
              style={{ background: 'var(--high-soft)', color: 'var(--high)', border: '1px solid var(--high-border)' }}
              title="Deployed read-only snapshot bundle"
            >
              Static
            </span>
          ) : (
            <button
              type="button"
              onClick={() => {
                setSyncAutoRun(false);
                setSyncOpen(true);
              }}
              className="cm-btn-accent inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-xs"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Sync
            </button>
          )}
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 min-h-0 overflow-hidden">
        {!snapshot || !adj ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 text-center p-6">
            <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>No snapshots yet.</p>
            <button
              type="button"
              onClick={() => setSyncOpen(true)}
              className="cm-btn-accent inline-flex items-center gap-1.5 rounded-md px-4 py-2 text-xs"
            >
              <RefreshCw className="h-3.5 w-3.5" /> Run First Sync
            </button>
          </div>
        ) : route.tab === 'calls' ? (
          <CallTreeExplorer
            graph={snapshot.graph}
            adj={adj}
            entrypoints={snapshot.entrypoints}
            rootId={route.root}
            focusId={route.focus}
            viewMode={route.view}
            query={callQuery}
            onQueryChange={handleQueryChange}
            onResetQuery={handleResetQuery}
            onViewModeChange={(view) => updateRoute({ view })}
            onSelectRoot={(root) => updateRoute({ root, focus: null })}
            onFocusChange={(focus) => updateRoute({ focus }, true)}
            onPreviewFile={(path) => setPreviewFilePath(path)}
            onOpenDefinition={(symId) => setDefSymbolId(symId)}
            buildShareUrl={buildSymbolShareUrl}
          />
        ) : route.tab === 'files' ? (
          <div className="grid h-full grid-cols-[276px_1fr] overflow-hidden">
            <FileTreePanel
              root={snapshot.fileTree}
              selectedPath={activeFile ? activeFile.path : activeFolder?.path ?? null}
              selectedType={activeFile ? 'file' : 'folder'}
              onSelectFile={(path) => {
                setSelectedFolder(null);
                updateRoute({ path });
              }}
              onSelectFolder={(node) => {
                setSelectedFolder(node);
                updateRoute({ path: node.path });
              }}
            />
            <FileDetailView
              selectedFile={activeFile}
              selectedFolder={activeFolder}
              graph={snapshot.graph}
              adj={adj}
              onSelectFile={(path) => {
                setSelectedFolder(null);
                updateRoute({ path });
              }}
              onOpenCallTree={(symbolId) => updateRoute({ tab: 'calls', root: symbolId, focus: null })}
              onOpenDefinition={(symbolId) => setDefSymbolId(symbolId)}
              buildFileUrl={buildFileDetailUrl}
            />
          </div>
        ) : route.tab === 'guide' && route.syncUuid ? (
          <GuideView
            versionId={route.syncUuid}
            llmStatus={config?.llm_status}
            staticMode={Boolean(config?.static_mode)}
            onPreviewFile={(path) => setPreviewFilePath(path)}
            onOpenDefinition={(symId) => setDefSymbolId(symId)}
            onTraceSymbol={(symId) => updateRoute({ tab: 'calls', root: symId, focus: null })}
            onOpenConfig={() => updateRoute({ tab: 'config' })}
          />
        ) : route.tab === 'config' && config ? (
          <ConfigView
            config={config}
            manifest={snapshot.manifest}
            onSaved={async () => {
              const fresh = await getConfig();
              setConfig(fresh);
            }}
            onOpenSync={(autoRun = false) => {
              setSyncAutoRun(autoRun);
              setSyncOpen(true);
            }}
            onOpenWizard={() => setWizardOpen(true)}
          />
        ) : (
          <ValidationView
            report={snapshot.validation}
            filter={route.vfilter}
            expandedFile={route.vfile}
            repoName={config?.name || snapshot.manifest.repo_name}
            targetPath={config?.static_mode ? null : config?.target_path || snapshot.manifest.target_path}
            profile={snapshot.manifest.profile}
            profileLabel={snapshot.manifest.profile_label}
            gitBranch={snapshot.manifest.git.branch}
            gitCommit={snapshot.manifest.git.commit}
            staticMode={Boolean(config?.static_mode)}
            onFilterChange={(vfilter) => updateRoute({ vfilter })}
            onExpandedFileChange={(vfile) => updateRoute({ vfile }, true)}
            onPreviewFile={(path) => setPreviewFilePath(path)}
          />
        )}
      </main>

      {/* Modals & Drawers */}
      <FilePreviewModal
        file={previewFile}
        detailUrl={previewFile ? buildFileDetailUrl(previewFile.path) : null}
        onClose={() => setPreviewFilePath(null)}
        onApplyFilter={(patch) => {
          updateRoute({
            tab: 'calls',
            ...(patch.layer ? { layer: patch.layer } : {}),
            ...(patch.role ? { role: patch.role } : {}),
            ...(patch.tag ? { tag: patch.tag } : {}),
            ...(patch.priority ? { minPriority: patch.priority as RouteState['minPriority'] } : {}),
          });
        }}
      />

      {snapshot && adj && (
        <DefinitionDrawer
          symbol={defSymbol}
          graph={snapshot.graph}
          adj={adj}
          staticMode={Boolean(config?.static_mode)}
          fileDetailUrl={defSymbol ? buildFileDetailUrl(defSymbol.file_path) : null}
          symbolShareUrl={defSymbol && route.root ? buildSymbolShareUrl(route.root, defSymbol.id) : null}
          onClose={() => setDefSymbolId(null)}
          onTraceAsRoot={(symId) => updateRoute({ tab: 'calls', root: symId, focus: null })}
          onPreviewFile={(path) => setPreviewFilePath(path)}
          onApplyFilter={(patch) => {
            updateRoute({
              tab: 'calls',
              ...(patch.layer ? { layer: patch.layer } : {}),
              ...(patch.role ? { role: patch.role } : {}),
              ...(patch.tag ? { tag: patch.tag } : {}),
              ...(patch.priority ? { minPriority: patch.priority as RouteState['minPriority'] } : {}),
            });
            setDefSymbolId(null);
          }}
        />
      )}

      {config && !config.static_mode && (
        <SyncModal
          config={config}
          open={syncOpen}
          autoRun={syncAutoRun}
          onClose={() => {
            setSyncOpen(false);
            setSyncAutoRun(false);
          }}
          onSynced={(index, newUuid) => {
            setVersionIndex(index);
            setLoadedUuid(null);
            updateRoute({ syncUuid: newUuid, focus: null });
          }}
          onOpenValidation={() => updateRoute({ tab: 'validation' })}
        />
      )}

      {wizardOpen && (
        <SetupWizard
          initialPath={config?.target_path || ''}
          initialName={config?.name && config.name !== 'new-project' ? config.name : ''}
          onCancel={config && !config.needs_setup ? () => setWizardOpen(false) : undefined}
          onComplete={async (shouldSync) => {
            const fresh = await getConfig();
            setConfig(fresh);
            setWizardOpen(false);
            if (shouldSync) {
              setSyncAutoRun(true);
              setSyncOpen(true);
            }
          }}
        />
      )}

      {config && !config.static_mode && (
        <DeployModal
          open={deployOpen}
          manifest={snapshot?.manifest ?? null}
          llmStatus={config.llm_status}
          onClose={() => setDeployOpen(false)}
        />
      )}
    </div>
  );
}
export default App;
