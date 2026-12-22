export type PriorityLevel = 'critical' | 'high' | 'normal' | 'low' | 'noise';

export const PRIORITY_RANK: Record<PriorityLevel, number> = {
  critical: 5,
  high: 4,
  normal: 3,
  low: 2,
  noise: 1,
};

export const PRIORITY_LABELS: Record<PriorityLevel, string> = {
  critical: 'Critical',
  high: 'High',
  normal: 'Normal',
  low: 'Low',
  noise: 'Noise',
};

export type MetaSource = 'explicit' | 'rule' | 'default';

export interface MetaField<T = unknown> {
  value: T;
  source: MetaSource;
}

export interface ResolvedMeta {
  priority: MetaField<PriorityLevel>;
  role: MetaField<string>;
  layer: MetaField<string>;
  tags: MetaField<string[]>;
  skip_children: MetaField<boolean>;
  owner?: MetaField<string>;
  notes?: MetaField<string>;
}

export interface SymbolRecord {
  id: string;
  name: string;
  qualname: string;
  kind: 'function' | 'async_function' | 'class' | 'method' | 'async_method';
  file_path: string;
  line: number;
  end_line: number;
  signature: string;
  parent_class: string | null;
  decorators: string[];
  docstring: string;
  has_docstring: boolean;
  has_meta: boolean;
  meta_location: string | null;
  meta: ResolvedMeta;
  meta_errors: string[];
  is_entrypoint: boolean;
  entrypoint_label: string | null;
}

export interface FileRecord {
  path: string;
  language: string;
  lines: number;
  docstring: string;
  has_docstring: boolean;
  has_meta: boolean;
  meta_location: string | null;
  meta: ResolvedMeta;
  meta_errors: string[];
  exports: string[];
  symbols: string[];
  parse_error: string | null;
}

export interface ExternalNode {
  id: string;
  name: string;
  module: string;
  is_external: true;
}

export interface CallEdge {
  from: string;
  to: string;
  line: number;
  awaited: boolean;
  in_loop: boolean;
  in_try: boolean;
  in_branch: boolean;
  resolution: 'self' | 'local' | 'import' | 'hint' | 'external';
}

export interface GraphData {
  files: Record<string, FileRecord>;
  symbols: Record<string, SymbolRecord>;
  external_nodes: Record<string, ExternalNode>;
  edges: CallEdge[];
}

export interface FileTreeNode {
  name: string;
  path: string;
  type: 'folder' | 'file';
  description?: string;
  description_source?: string;
  children?: FileTreeNode[];
  file_count?: number;
  lines: number;
  symbols_count: number;
  layer?: string;
  priority?: PriorityLevel;
  role?: string;
  has_docstring?: boolean;
  has_meta?: boolean;
  doc_coverage_pct?: number;
  meta_coverage_pct?: number;
}

export interface EntryPoint {
  id: string;
  label: string;
  name: string;
  file_path: string;
  line: number;
  layer: string;
  priority: PriorityLevel;
}

export interface ValidationSummary {
  files_total: number;
  files_with_docstring: number;
  files_with_meta: number;
  files_missing_both: number;
  files_missing_docstring_only: number;
  files_missing_meta_only: number;
  symbols_total: number;
  symbols_complete: number;
  symbols_docstring_only: number;
  symbols_meta_only: number;
  symbols_missing_both: number;
  malformed_count: number;
  file_doc_coverage_pct: number;
  file_meta_coverage_pct: number;
  symbol_doc_coverage_pct: number;
  symbol_meta_coverage_pct: number;
}

export interface ValidationIssueItem {
  id: string;
  file: string;
  qualname: string;
  kind: string;
  line: number;
  is_entrypoint: boolean;
  status?: 'docstring_only' | 'meta_only' | 'missing_both';
}

export interface ValidationFileEntry {
  path: string;
  lines: number;
  module_has_docstring: boolean;
  module_has_meta: boolean;
  parse_error: string | null;
  symbols_total: number;
  complete: number;
  docstring_only: number;
  meta_only: number;
  missing_both: number;
  doc_coverage_pct: number;
  meta_coverage_pct: number;
  issues: ValidationIssueItem[];
  malformed: { file: string; symbol: string | null; line: number; error: string }[];
}

export interface ValidationReport {
  summary: ValidationSummary;
  files_missing_both: string[];
  files_missing_docstring_only: string[];
  files_missing_meta_only: string[];
  symbols_missing_both: ValidationIssueItem[];
  symbols_docstring_only: ValidationIssueItem[];
  symbols_meta_only: ValidationIssueItem[];
  malformed: { file: string; symbol: string | null; line: number; error: string }[];
  per_file: ValidationFileEntry[];
}

export interface ScanStats {
  files: number;
  symbols: number;
  edges: number;
  external_nodes: number;
  entrypoints: number;
  total_lines: number;
  ignored_dirs: number;
  ignored_by_docignore: number;
  ignored_by_profile: number;
}

export interface VersionSummary {
  id: string;
  uuid: string;
  name: string;
  profile: string;
  profile_label: string;
  created_at: string;
  git_commit: string | null;
  git_branch: string | null;
  stats: ScanStats;
  coverage: ValidationSummary;
}

export interface VersionIndex {
  latest_id: string | null;
  latest_uuid?: string | null;
  versions: VersionSummary[];
}

export interface ManifestData {
  id: string;
  uuid?: string;
  name: string;
  repo_name: string;
  target_path: string;
  language: string;
  profile: string;
  profile_label: string;
  created_at: string;
  git: { commit: string | null; branch: string | null; dirty: string };
  stats: ScanStats;
  coverage: ValidationSummary;
  ignore_rules: { line: number; pattern: string; negated: boolean }[];
  ignore_errors: string[];
  ignored_dirs: { path: string; rule: string }[];
  ignored_by_docignore_sample: { path: string; rule: string }[];
  ignored_by_profile_sample: string[];
  config_snapshot?: {
    language: string;
    target_path: string;
    profile: string;
    include_patterns: string[];
    exclude_patterns: string[];
    layer_rules: { pattern: string; layer: string }[];
    folder_descriptions: Record<string, string>;
    entry_point_decorators: string[];
    defaults: Record<string, unknown>;
  };
}

export interface GuideRef {
  label: string;
  type: 'file' | 'symbol';
  path: string;
  symbol_id?: string;
}

export interface GuideData {
  title: string;
  tldr: string;
  generated_at: string;
  model: string;
  snapshot_id: string;
  snapshot_uuid?: string;
  snapshot_name: string;
  architecture_overview: {
    summary: string;
    mental_model_bullets: string[];
  };
  data_flow_walkthrough: {
    step: number;
    title: string;
    summary: string;
    refs: GuideRef[];
  }[];
  subsystems: {
    name: string;
    purpose: string;
    key_files: { path: string; role?: string; summary: string }[];
    key_symbols: { symbol_id: string; label: string; why: string }[];
  }[];
  entry_points_guide: {
    symbol_id: string;
    label: string;
    summary: string;
    downstream_highlights: { symbol_id: string; label: string }[];
  }[];
  gotchas_and_conventions: string[];
  reading_order: { order: number; path: string; why: string }[];
}

export interface ScanProfile {
  label: string;
  description: string;
  include_patterns: string[];
  exclude_patterns: string[];
}

export interface LlmStatus {
  configured: boolean;
  provider: string | null;
  model: string | null;
  api_key_env: string;
  message: string;
}

export interface CheckPathResult {
  exists: boolean;
  resolved_path?: string;
  suggested_name?: string;
  top_dirs?: string[];
  top_files?: string[];
  detected_decorators?: { name: string; count: number }[];
  py_files?: number;
  has_dotenv?: boolean;
  error?: string;
}

export interface AppConfig {
  needs_setup?: boolean;
  static_mode?: boolean;
  name: string;
  language: string;
  target_path: string;
  default_profile: string;
  profiles: Record<string, ScanProfile>;
  layer_rules: { pattern: string; layer: string }[];
  folder_descriptions?: Record<string, string>;
  entry_point_decorators?: string[];
  defaults: Record<string, unknown>;
  llm?: Record<string, string>;
  llm_status?: LlmStatus;
  ignore_file: string;
  ignore_text?: string;
  ignore_rules: { line: number; pattern: string; negated: boolean }[];
  raw_config?: Record<string, unknown> | null;
}

export interface PreviewScanResult {
  target_path: string;
  language: string;
  profile: string;
  profile_label: string;
  profile_description: string;
  include_patterns: string[];
  exclude_patterns: string[];
  ignore_file: string;
  ignore_rules: { line: number; pattern: string; negated: boolean }[];
  ignore_errors: string[];
  included_count: number;
  included_files: string[];
  ignored_dirs: { path: string; rule: string }[];
  ignored_by_docignore_count: number;
  ignored_by_docignore: { path: string; rule: string }[];
  ignored_by_profile_count: number;
  ignored_by_profile: string[];
}

export interface SnapshotBundle {
  manifest: ManifestData;
  fileTree: FileTreeNode;
  graph: GraphData;
  entrypoints: EntryPoint[];
  validation: ValidationReport;
}

export interface SourceSnippet {
  file: string;
  start_line: number;
  end_line: number;
  total_lines: number;
  truncated: boolean;
  code: string;
}
