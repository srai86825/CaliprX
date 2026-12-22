import { useEffect, useMemo, useState } from 'react';
import { FolderTree, GitBranch, Loader2, RefreshCw, ShieldCheck } from 'lucide-react';
import { getConfig, getVersions, loadSnapshot } from './api';
import { buildAdjacencyIndex } from './lib/filterGraph';
import type { AppConfig, FileTreeNode, SnapshotBundle, VersionIndex, VersionSummary } from './types';
import { FileTreePanel } from './components/FileTreePanel';
import { FileDetailView } from './components/FileDetailView';
import { CallTreeExplorer } from './components/CallTreeExplorer';
import { ValidationView } from './components/ValidationView';
import { VersionPicker } from './components/VersionPicker';
import { SyncModal } from './components/SyncModal';

type Tab = 'files' | 'calls' | 'validation';

export function App() {
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [versionIndex, setVersionIndex] = useState<VersionIndex>({ latest_id: null, versions: [] });
  const [activeVersionId, setActiveVersionId] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<SnapshotBundle | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [tab, setTab] = useState<Tab>('calls');
  const [selectedFilePath, setSelectedFilePath] = useState<string | null>(null);
  const [selectedFolder, setSelectedFolder] = useState<FileTreeNode | null>(null);
  const [callRootId, setCallRootId] = useState<string | null>(null);
  const [syncOpen, setSyncOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function boot() {
      try {
        const [cfg, idx] = await Promise.all([getConfig(), getVersions()]);
        if (cancelled) return;
        setConfig(cfg);
        setVersionIndex(idx);
        const startId = idx.latest_id ?? idx.versions[0]?.id ?? null;
        setActiveVersionId(startId);
        if (startId) {
          const bundle = await loadSnapshot(startId);
          if (cancelled) return;
          setSnapshot(bundle);
          setCallRootId(bundle.entrypoints[0]?.id ?? null);
          const firstFile = Object.keys(bundle.graph.files)[0] ?? null;
          setSelectedFilePath(firstFile);
        }
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    boot();
    return () => {
      cancelled = true;
    };
  }, []);

  async function switchVersion(versionId: string) {
    setActiveVersionId(versionId);
    setLoading(true);
    setError(null);
    try {
      const bundle = await loadSnapshot(versionId);
      setSnapshot(bundle);
      setCallRootId((prev) =>
        prev && bundle.graph.symbols[prev] ? prev : bundle.entrypoints[0]?.id ?? null,
      );
      setSelectedFilePath((prev) =>
        prev && bundle.graph.files[prev] ? prev : Object.keys(bundle.graph.files)[0] ?? null,
      );
      setSelectedFolder(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }

  const adj = useMemo(
    () => (snapshot ? buildAdjacencyIndex(snapshot.graph) : null),
    [snapshot],
  );

  function handleRenamed(updated: VersionSummary) {
    setVersionIndex((prev) => ({
      ...prev,
      versions: prev.versions.map((v) => (v.id === updated.id ? updated : v)),
    }));
  }

  function handleOpenFile(path: string) {
    setSelectedFilePath(path);
    setSelectedFolder(null);
    setTab('files');
  }

  function handleOpenCallTree(symbolId: string) {
    setCallRootId(symbolId);
    setTab('calls');
  }

  if (loading && !snapshot) {
    return (
      <div className="flex h-screen items-center justify-center bg-zinc-950 text-zinc-400">
        <Loader2 className="mr-2 h-5 w-5 animate-spin text-indigo-400" />
        Loading callmark...
      </div>
    );
  }

  if (error && !snapshot) {
    return (
      <div className="flex h-screen items-center justify-center bg-zinc-950 p-6">
        <div className="max-w-md rounded-xl border border-rose-500/30 bg-rose-500/10 p-6 text-center space-y-2">
          <h1 className="text-sm font-semibold text-rose-200">Unable to connect to callmark server</h1>
          <p className="text-xs text-rose-300/80 font-mono-code">{error}</p>
        </div>
      </div>
    );
  }

  const selectedFile = selectedFilePath && snapshot ? snapshot.graph.files[selectedFilePath] ?? null : null;

  return (
    <div className="flex h-screen flex-col bg-zinc-950 text-zinc-100 overflow-hidden">
      {/* Top Bar */}
      <header className="flex h-12 shrink-0 items-center justify-between gap-4 border-b border-zinc-800 bg-zinc-950 px-4">
        <div className="flex items-center gap-4 min-w-0">
          <div className="flex items-center gap-2 shrink-0">
            <div className="flex h-6 w-6 items-center justify-center rounded-md bg-indigo-600 text-xs font-bold text-white">
              cm
            </div>
            <span className="font-mono-code text-sm font-semibold tracking-tight text-zinc-100">
              callmark
            </span>
            {config && (
              <span className="hidden sm:inline rounded border border-zinc-800 bg-zinc-900 px-1.5 py-0.5 font-mono-code text-[10px] text-zinc-400">
                {config.name} · {config.language}
              </span>
            )}
          </div>

          <nav className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setTab('calls')}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition ${
                tab === 'calls'
                  ? 'bg-indigo-500/20 text-indigo-200 ring-1 ring-inset ring-indigo-500/30'
                  : 'text-zinc-400 hover:bg-zinc-800/70 hover:text-zinc-200'
              }`}
            >
              <GitBranch className="h-3.5 w-3.5" />
              Call Tree
            </button>
            <button
              type="button"
              onClick={() => setTab('files')}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition ${
                tab === 'files'
                  ? 'bg-indigo-500/20 text-indigo-200 ring-1 ring-inset ring-indigo-500/30'
                  : 'text-zinc-400 hover:bg-zinc-800/70 hover:text-zinc-200'
              }`}
            >
              <FolderTree className="h-3.5 w-3.5" />
              Files &amp; Map
            </button>
            <button
              type="button"
              onClick={() => setTab('validation')}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition ${
                tab === 'validation'
                  ? 'bg-indigo-500/20 text-indigo-200 ring-1 ring-inset ring-indigo-500/30'
                  : 'text-zinc-400 hover:bg-zinc-800/70 hover:text-zinc-200'
              }`}
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              Validation
              {snapshot && (
                <span className="rounded bg-zinc-800 px-1 py-0.5 font-mono-code text-[9px] text-zinc-300">
                  {snapshot.validation.summary.symbol_meta_coverage_pct.toFixed(0)}%
                </span>
              )}
            </button>
          </nav>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {snapshot && (
            <div className="hidden lg:flex items-center gap-2 mr-1 font-mono-code text-[10px] text-zinc-500">
              <span>{snapshot.manifest.stats.files}f</span>
              <span>·</span>
              <span>{snapshot.manifest.stats.symbols}s</span>
              <span>·</span>
              <span>{snapshot.manifest.stats.edges}e</span>
              {snapshot.manifest.git.commit && (
                <>
                  <span>·</span>
                  <span>{snapshot.manifest.git.commit}</span>
                </>
              )}
            </div>
          )}

          <VersionPicker
            versions={versionIndex.versions}
            activeId={activeVersionId}
            latestId={versionIndex.latest_id}
            onSelect={switchVersion}
            onRenamed={handleRenamed}
          />

          <button
            type="button"
            onClick={() => setSyncOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-indigo-500"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Sync
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 min-h-0 overflow-hidden">
        {!snapshot || !adj ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 text-center p-6">
            <p className="text-sm text-zinc-300">No snapshots yet.</p>
            <button
              type="button"
              onClick={() => setSyncOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-4 py-2 text-xs font-medium text-white hover:bg-indigo-500"
            >
              <RefreshCw className="h-3.5 w-3.5" /> Run First Sync
            </button>
          </div>
        ) : tab === 'calls' ? (
          <CallTreeExplorer
            graph={snapshot.graph}
            adj={adj}
            entrypoints={snapshot.entrypoints}
            rootId={callRootId}
            onSelectRoot={setCallRootId}
            onOpenFile={handleOpenFile}
          />
        ) : tab === 'files' ? (
          <div className="grid h-full grid-cols-[280px_1fr] overflow-hidden">
            <FileTreePanel
              root={snapshot.fileTree}
              selectedPath={selectedFile ? selectedFile.path : selectedFolder?.path ?? null}
              selectedType={selectedFile ? 'file' : 'folder'}
              onSelectFile={(path) => {
                setSelectedFilePath(path);
                setSelectedFolder(null);
              }}
              onSelectFolder={(node) => {
                setSelectedFilePath(null);
                setSelectedFolder(node);
              }}
            />
            <FileDetailView
              selectedFile={selectedFile}
              selectedFolder={selectedFolder}
              graph={snapshot.graph}
              adj={adj}
              onSelectFile={(path) => {
                setSelectedFilePath(path);
                setSelectedFolder(null);
              }}
              onOpenCallTree={handleOpenCallTree}
            />
          </div>
        ) : (
          <ValidationView report={snapshot.validation} onOpenFile={handleOpenFile} />
        )}
      </main>

      {config && (
        <SyncModal
          config={config}
          open={syncOpen}
          onClose={() => setSyncOpen(false)}
          onSynced={(index, newId) => {
            setVersionIndex(index);
            switchVersion(newId);
          }}
          onOpenValidation={() => setTab('validation')}
        />
      )}
    </div>
  );
}
export default App;
