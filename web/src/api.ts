import type {
  AppConfig,
  EntryPoint,
  FileTreeNode,
  GraphData,
  ManifestData,
  PreviewScanResult,
  SnapshotBundle,
  SourceSnippet,
  ValidationReport,
  VersionIndex,
  VersionSummary,
} from './types';

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  if (!res.ok) {
    let msg = `${res.status} ${res.statusText}`;
    try {
      const err = await res.json();
      if (err?.error) msg = err.error;
    } catch {
      // ignore parse failure
    }
    throw new Error(msg);
  }
  return res.json() as Promise<T>;
}

export async function getConfig(): Promise<AppConfig> {
  return fetchJson<AppConfig>('/api/config');
}

export async function getVersions(): Promise<VersionIndex> {
  return fetchJson<VersionIndex>('/api/versions');
}

export async function loadSnapshot(versionId: string): Promise<SnapshotBundle> {
  const [manifest, fileTree, graph, entrypoints, validation] = await Promise.all([
    fetchJson<ManifestData>(`/api/versions/${encodeURIComponent(versionId)}/manifest`),
    fetchJson<FileTreeNode>(`/api/versions/${encodeURIComponent(versionId)}/file_tree`),
    fetchJson<GraphData>(`/api/versions/${encodeURIComponent(versionId)}/graph`),
    fetchJson<EntryPoint[]>(`/api/versions/${encodeURIComponent(versionId)}/entrypoints`),
    fetchJson<ValidationReport>(`/api/versions/${encodeURIComponent(versionId)}/validation`),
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
): Promise<{ manifest: ManifestData; validation_summary: ValidationReport['summary']; index: VersionIndex }> {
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
