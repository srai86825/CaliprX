import type {
  AppConfig,
  CheckPathResult,
  EntryPoint,
  FileTreeNode,
  GraphData,
  GuideData,
  LlmStatus,
  ManifestData,
  PreviewScanResult,
  SnapshotBundle,
  SourceSnippet,
  ValidationReport,
  VersionIndex,
  VersionSummary,
} from './types';

let detectedStaticMode: boolean | null = null;

export function isStaticMode(): boolean {
  return detectedStaticMode === true;
}

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  if (!res.ok) {
    let msg = `${res.status} ${res.statusText}`;
    try {
      const err = await res.json();
      if (err?.error) msg = err.error;
    } catch {
      // ignore
    }
    throw new Error(msg);
  }
  const ct = (res.headers.get('content-type') || '').toLowerCase();
  if (ct && !ct.includes('json')) {
    throw new Error(`Expected JSON from ${url} but received ${ct.split(';')[0]}`);
  }
  return res.json() as Promise<T>;
}

export async function getConfig(): Promise<AppConfig> {
  const envStatic = import.meta.env.VITE_STATIC_MODE === 'true';
  if (!envStatic) {
    try {
      const cfg = await fetchJson<AppConfig>('/api/config');
      detectedStaticMode = Boolean(cfg.static_mode);
      return cfg;
    } catch {
      // Fallback transparently to bundled static snapshot data (Vercel / GitHub Pages / Netlify)
    }
  }
  const staticCfg = await fetchJson<AppConfig>('/static-data/config.json');
  detectedStaticMode = true;
  return { ...staticCfg, static_mode: true };
}

export async function getVersions(): Promise<VersionIndex> {
  if (isStaticMode()) {
    return fetchJson<VersionIndex>('/static-data/versions/index.json');
  }
  try {
    return await fetchJson<VersionIndex>('/api/versions');
  } catch {
    const idx = await fetchJson<VersionIndex>('/static-data/versions/index.json');
    detectedStaticMode = true;
    return idx;
  }
}

export async function loadSnapshot(versionId: string): Promise<SnapshotBundle> {
  const prefix = isStaticMode()
    ? `/static-data/versions/${encodeURIComponent(versionId)}`
    : `/api/versions/${encodeURIComponent(versionId)}`;
  const ext = isStaticMode() ? '.json' : '';
  const [manifest, fileTree, graph, entrypoints, validation] = await Promise.all([
    fetchJson<ManifestData>(`${prefix}/manifest${ext}`),
    fetchJson<FileTreeNode>(`${prefix}/file_tree${ext}`),
    fetchJson<GraphData>(`${prefix}/graph${ext}`),
    fetchJson<EntryPoint[]>(`${prefix}/entrypoints${ext}`),
    fetchJson<ValidationReport>(`${prefix}/validation${ext}`),
  ]);
  return { manifest, fileTree, graph, entrypoints, validation };
}

export async function previewScan(profile: string): Promise<PreviewScanResult> {
  return fetchJson<PreviewScanResult>('/api/preview-scan', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ profile }),
  });
}

export async function triggerSync(
  profile: string,
  name?: string,
): Promise<{
  manifest: ManifestData;
  validation_summary: ValidationReport['summary'];
  llm_status?: LlmStatus;
  index: VersionIndex;
}> {
  return fetchJson('/api/sync', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ profile, name: name?.trim() || undefined }),
  });
}

export async function renameVersion(versionId: string, name: string): Promise<VersionSummary> {
  return fetchJson<VersionSummary>(`/api/versions/${encodeURIComponent(versionId)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name }),
  });
}

export async function fetchSourceSnippet(
  file: string,
  line: number,
  endLine?: number,
): Promise<SourceSnippet> {
  const sp = new URLSearchParams({ file, line: String(line) });
  if (endLine) sp.set('end_line', String(endLine));
  return fetchJson<SourceSnippet>(`/api/source?${sp.toString()}`);
}

export async function fetchGuide(versionId: string): Promise<GuideData | null> {
  const url = isStaticMode()
    ? `/static-data/versions/${encodeURIComponent(versionId)}/guide.json`
    : `/api/versions/${encodeURIComponent(versionId)}/guide`;
  const res = await fetch(url);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
  const ct = (res.headers.get('content-type') || '').toLowerCase();
  if (ct && !ct.includes('json')) return null;
  return res.json() as Promise<GuideData>;
}

export async function generateGuideForVersion(versionId: string): Promise<GuideData> {
  return fetchJson<GuideData>(`/api/versions/${encodeURIComponent(versionId)}/generate-guide`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });
}

export async function saveConfig(
  configObj: Record<string, unknown>,
  ignoreText?: string,
): Promise<{ ok: boolean; llm_status?: LlmStatus }> {
  return fetchJson<{ ok: boolean; llm_status?: LlmStatus }>('/api/config', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ config: configObj, ...(ignoreText !== undefined ? { ignore_text: ignoreText } : {}) }),
  });
}

export async function saveIgnore(text: string): Promise<{ ok: boolean; errors: string[] }> {
  return fetchJson<{ ok: boolean; errors: string[] }>('/api/ignore', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text }),
  });
}

export async function checkTargetPath(path: string): Promise<CheckPathResult> {
  return fetchJson<CheckPathResult>('/api/check-path', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ path }),
  });
}

export async function exportSiteBundle(
  versions?: string[],
): Promise<{ out_dir: string; count: number; latest_uuid: string | null }> {
  return fetchJson<{ out_dir: string; count: number; latest_uuid: string | null }>('/api/export', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ versions: versions || null }),
  });
}

export interface BundledPrompts {
  annotate_prompt: string;
  agent_rules: string;
  config_example: string;
  docignore_example: string;
}

export async function fetchBundledPrompts(): Promise<BundledPrompts> {
  return fetchJson<BundledPrompts>('/api/prompts');
}
