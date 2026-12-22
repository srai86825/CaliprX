import type { PriorityLevel } from '../types';

export type AppTab = 'calls' | 'files' | 'guide' | 'validation' | 'config';
export type CallViewMode = 'canvas' | 'outline';
export type ValidationFilter = 'gaps' | 'all' | 'missing_both' | 'doc_only' | 'meta_only';

export interface RouteState {
  syncUuid: string | null;
  tab: AppTab;
  // Calls tab
  root: string | null;
  focus: string | null;
  minPriority: PriorityLevel;
  role: string;
  layer: string;
  tag: string;
  q: string;
  ext: boolean;
  view: CallViewMode;
  depth: number;
  // Files tab
  path: string | null;
  // Validation tab
  vfilter: ValidationFilter;
  vfile: string | null;
}

export const DEFAULT_ROUTE: RouteState = {
  syncUuid: null,
  tab: 'calls',
  root: null,
  focus: null,
  minPriority: 'noise',
  role: 'all',
  layer: 'all',
  tag: '',
  q: '',
  ext: false,
  view: 'canvas',
  depth: 8,
  path: null,
  vfilter: 'gaps',
  vfile: null,
};

const VALID_PRIORITIES = new Set<PriorityLevel>(['critical', 'high', 'normal', 'low', 'noise']);
const VALID_VFILTERS = new Set<ValidationFilter>(['gaps', 'all', 'missing_both', 'doc_only', 'meta_only']);

export function parseRoute(pathname: string, search: string): RouteState {
  const state: RouteState = { ...DEFAULT_ROUTE };
  const match = /^\/sync\/([^/]+)(?:\/([^/]+))?/.exec(pathname);
  if (match) {
    state.syncUuid = decodeURIComponent(match[1]);
    const rawTab = match[2];
    if (
      rawTab === 'calls' ||
      rawTab === 'files' ||
      rawTab === 'guide' ||
      rawTab === 'validation' ||
      rawTab === 'config'
    ) {
      state.tab = rawTab;
    }
  }

  const sp = new URLSearchParams(search);
  if (sp.get('root')) state.root = sp.get('root');
  if (sp.get('focus')) state.focus = sp.get('focus');
  const minP = sp.get('min') as PriorityLevel | null;
  if (minP && VALID_PRIORITIES.has(minP)) state.minPriority = minP;
  if (sp.get('role')) state.role = sp.get('role')!;
  if (sp.get('layer')) state.layer = sp.get('layer')!;
  if (sp.get('tag')) state.tag = sp.get('tag')!;
  if (sp.get('q')) state.q = sp.get('q')!;
  if (sp.get('ext') === '1') state.ext = true;
  if (sp.get('view') === 'outline' || sp.get('view') === 'canvas') state.view = sp.get('view') as CallViewMode;
  const depthNum = Number(sp.get('depth'));
  if (Number.isFinite(depthNum) && depthNum >= 1 && depthNum <= 20) state.depth = depthNum;
  if (sp.get('path')) state.path = sp.get('path');
  const vf = sp.get('filter') as ValidationFilter | null;
  if (vf && VALID_VFILTERS.has(vf)) state.vfilter = vf;
  if (sp.get('file')) state.vfile = sp.get('file');

  return state;
}

export function buildRouteUrl(state: RouteState): string {
  const uuid = state.syncUuid || 'latest';
  const base = `/sync/${encodeURIComponent(uuid)}/${state.tab}`;
  const sp = new URLSearchParams();

  if (state.tab === 'calls') {
    if (state.root) sp.set('root', state.root);
    if (state.focus) sp.set('focus', state.focus);
    if (state.minPriority !== 'noise') sp.set('min', state.minPriority);
    if (state.role !== 'all') sp.set('role', state.role);
    if (state.layer !== 'all') sp.set('layer', state.layer);
    if (state.tag.trim()) sp.set('tag', state.tag.trim());
    if (state.q.trim()) sp.set('q', state.q.trim());
    if (state.ext) sp.set('ext', '1');
    if (state.view !== 'canvas') sp.set('view', state.view);
    if (state.depth !== 8) sp.set('depth', String(state.depth));
  } else if (state.tab === 'files') {
    if (state.path) sp.set('path', state.path);
  } else if (state.tab === 'validation') {
    if (state.vfilter !== 'gaps') sp.set('filter', state.vfilter);
    if (state.vfile) sp.set('file', state.vfile);
  }

  const qs = sp.toString();
  return qs ? `${base}?${qs}` : base;
}

export function pushRoute(state: RouteState, replace = false): void {
  const url = buildRouteUrl(state);
  const current = window.location.pathname + window.location.search;
  if (url === current) return;
  if (replace) window.history.replaceState(null, '', url);
  else window.history.pushState(null, '', url);
}
