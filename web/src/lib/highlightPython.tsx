import type { ReactNode } from 'react';

const PY_KEYWORDS = new Set([
  'async', 'await', 'def', 'class', 'return', 'yield', 'from', 'import', 'as',
  'if', 'elif', 'else', 'for', 'while', 'break', 'continue', 'pass', 'raise',
  'try', 'except', 'finally', 'with', 'lambda', 'and', 'or', 'not', 'in', 'is',
  'global', 'nonlocal', 'assert', 'del', 'match', 'case',
]);

const PY_CONSTANTS = new Set(['None', 'True', 'False', 'self', 'cls']);

const TOKEN_RE =
  /(#.*$)|("""[\s\S]*?"""|'''[\s\S]*?'''|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')|(@[A-Za-z_][A-Za-z0-9_\.]*)|(\b\d+(?:\.\d+)?\b)|(\b[A-Za-z_][A-Za-z0-9_]*\b)/;

/**
 * Lightweight zero-dependency Python line highlighter for the Definition Drawer.
 */
export function highlightPythonLine(line: string, inMultilineString: boolean): {
  nodes: ReactNode[];
  nextInMultiline: boolean;
} {
  // Handle continuation lines inside triple-quoted docstrings
  if (inMultilineString) {
    const closeIdx = line.indexOf('"""') !== -1 ? line.indexOf('"""') : line.indexOf("'''");
    if (closeIdx === -1) {
      return {
        nodes: [<span key="ms" style={{ color: '#86c6a8' }}>{line || ' '}</span>],
        nextInMultiline: true,
      };
    }
    const endPos = closeIdx + 3;
    const head = line.slice(0, endPos);
    const tail = line.slice(endPos);
    const rest = highlightPythonLine(tail, false);
    return {
      nodes: [
        <span key="ms-end" style={{ color: '#86c6a8' }}>{head}</span>,
        ...rest.nodes,
      ],
      nextInMultiline: rest.nextInMultiline,
    };
  }

  // Detect start of an unclosed triple-quoted string on this line
  const tripleDoubleCount = (line.match(/"""/g) || []).length;
  const tripleSingleCount = (line.match(/'''/g) || []).length;
  if (tripleDoubleCount % 2 === 1 || tripleSingleCount % 2 === 1) {
    const marker = tripleDoubleCount % 2 === 1 ? '"""' : "'''";
    const startIdx = line.indexOf(marker);
    const before = line.slice(0, startIdx);
    const after = line.slice(startIdx);
    const beforeHl = highlightPythonLine(before, false);
    return {
      nodes: [
        ...beforeHl.nodes,
        <span key="ms-start" style={{ color: '#86c6a8' }}>{after}</span>,
      ],
      nextInMultiline: true,
    };
  }

  const nodes: ReactNode[] = [];
  let rest = line;
  let k = 0;

  while (rest.length > 0) {
    const m = TOKEN_RE.exec(rest);
    if (!m || m.index === undefined) {
      nodes.push(<span key={k++}>{rest}</span>);
      break;
    }
    if (m.index > 0) {
      nodes.push(<span key={k++}>{rest.slice(0, m.index)}</span>);
    }
    const token = m[0];
    if (m[1]) {
      // Comment
      nodes.push(<span key={k++} style={{ color: '#6e7681', fontStyle: 'italic' }}>{token}</span>);
    } else if (m[2]) {
      // String
      nodes.push(<span key={k++} style={{ color: '#86c6a8' }}>{token}</span>);
    } else if (m[3]) {
      // Decorator
      nodes.push(<span key={k++} style={{ color: '#fbbf24' }}>{token}</span>);
    } else if (m[4]) {
      // Number
      nodes.push(<span key={k++} style={{ color: '#f59e0b' }}>{token}</span>);
    } else if (m[5]) {
      if (PY_KEYWORDS.has(token)) {
        nodes.push(<span key={k++} style={{ color: '#fb923c', fontWeight: 500 }}>{token}</span>);
      } else if (PY_CONSTANTS.has(token)) {
        nodes.push(<span key={k++} style={{ color: '#38bdf8' }}>{token}</span>);
      } else if (rest.slice(m.index + token.length).startsWith('(')) {
        // Call or def name
        nodes.push(<span key={k++} style={{ color: '#fde68a' }}>{token}</span>);
      } else {
        nodes.push(<span key={k++}>{token}</span>);
      }
    }
    rest = rest.slice(m.index + token.length);
  }

  return { nodes: nodes.length ? nodes : [<span key="empty"> </span>], nextInMultiline: false };
}

export function highlightPythonBlock(code: string): ReactNode[][] {
  let inMultiline = false;
  return code.split('\n').map((line) => {
    const res = highlightPythonLine(line, inMultiline);
    inMultiline = res.nextInMultiline;
    return res.nodes;
  });
}
