export interface ParsedSignature {
  isAsync: boolean;
  isClass: boolean;
  name: string;
  params: { raw: string; name: string; type: string | null }[];
  paramsCompact: string;
  returnType: string | null;
}

/**
 * Split a Python signature like:
 *   "async def _run_probe_background(req: StartProbeRequest) -> None"
 * into structured params + return type for crisp N-ary tree nodes.
 */
export function parseSignature(sig: string): ParsedSignature {
  const s = sig.trim();
  if (s.startsWith('class ')) {
    const m = /^class\s+([^\s(]+)(?:\((.*)\))?/.exec(s);
    const baseRaw = m?.[2]?.trim() || '';
    return {
      isAsync: false,
      isClass: true,
      name: m?.[1] || s,
      params: baseRaw ? [{ raw: baseRaw, name: 'bases', type: baseRaw }] : [],
      paramsCompact: baseRaw ? `(${baseRaw})` : '()',
      returnType: 'class',
    };
  }

  const isAsync = s.startsWith('async ');
  const m = /^(?:async\s+)?def\s+([^(]+)\((.*)\)(?:\s*->\s*(.+))?$/.exec(s);
  if (!m) {
    return {
      isAsync,
      isClass: false,
      name: s,
      params: [],
      paramsCompact: '(…)',
      returnType: null,
    };
  }

  const name = m[1].trim();
  const rawParams = m[2].trim();
  const returnType = m[3]?.trim() || null;

  // Split params respecting nested brackets [...]
  const parts: string[] = [];
  if (rawParams) {
    let depth = 0;
    let cur = '';
    for (const ch of rawParams) {
      if (ch === '[' || ch === '(' || ch === '{') depth++;
      else if (ch === ']' || ch === ')' || ch === '}') depth = Math.max(0, depth - 1);
      if (ch === ',' && depth === 0) {
        if (cur.trim()) parts.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    if (cur.trim()) parts.push(cur.trim());
  }

  const params = parts
    .filter((p) => p !== 'self' && p !== 'cls')
    .map((raw) => {
      const colonIdx = raw.indexOf(':');
      if (colonIdx === -1) return { raw, name: raw, type: null };
      return {
        raw,
        name: raw.slice(0, colonIdx).trim(),
        type: raw.slice(colonIdx + 1).trim(),
      };
    });

  const compactNames = params.map((p) => p.name).join(', ');
  const paramsCompact =
    params.length === 0
      ? '()'
      : compactNames.length > 34
        ? `(${params.slice(0, 2).map((p) => p.name).join(', ')}, +${params.length - 2})`
        : `(${compactNames})`;

  return {
    isAsync,
    isClass: false,
    name,
    params,
    paramsCompact,
    returnType,
  };
}
