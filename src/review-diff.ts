import type { ReviewThreadRoot } from '../shared/native-review-threads';

export type ReviewAnchor = Omit<ReviewThreadRoot, 'body'>;
export type DiffLineAnchor = { path: string; line: number; side: 'old' | 'new'; hunk: number };

function headerPath(raw: string, prefix: string): string | null {
  let value = raw.split('\t', 1)[0];
  if (value === '/dev/null') return null;
  if (value.startsWith('"')) {
    if (!value.endsWith('"')) return null;
    const bytes: number[] = [], text = value.slice(1, -1);
    for (let at = 0; at < text.length;) {
      const ch = text[at++];
      if (ch === '\\') {
        const octal = /^[0-3][0-7]{2}/.exec(text.slice(at, at + 3));
        if (octal) { bytes.push(Number.parseInt(octal[0], 8)); at += 3; }
        else if (text[at] === '"') bytes.push(text.charCodeAt(at++));
        else return null;
      } else {
        const code = text.codePointAt(at - 1)!;
        if (code > 0xffff) at++;
        bytes.push(...new TextEncoder().encode(String.fromCodePoint(code)));
      }
    }
    try { value = new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(bytes)); } catch { return null; }
  }
  const path = value.startsWith(prefix) ? value.slice(prefix.length) : '';
  if (!path || /[:\\\x00-\x1f\x7f]/.test(path) || path.length > 2048 ||
      path.split('/').some(part => !part || part === '.' || part === '..')) return null;
  return path;
}

// Only completed, ordinary unified hunks provide coordinates. Keep the raw diff readable even when no coordinates can be proved.
export function indexReviewDiff(text: string) {
  const rows = text.split('\n');
  const anchors = new Map<number, DiffLineAnchor[]>();
  let previous: string | null = null, next: string | null = null;
  let baseHeader = false, headHeader = false, id = 0;
  for (let i = 0; i < rows.length; i++) {
    const line = rows[i].replace(/\r$/, '');
    if (line.startsWith('diff --git ')) { previous = next = null; baseHeader = headHeader = false; }
    if (line.startsWith('--- ')) { previous = headerPath(line.slice(4), 'a/'); baseHeader = true; headHeader = false; }
    if (baseHeader && line.startsWith('+++ ')) { next = headerPath(line.slice(4), 'b/'); headHeader = true; }
    const header = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@(?:.*)$/.exec(line);
    if (!header || !baseHeader || !headHeader) continue;
    let oldLine = Number(header[1]), oldLeft = Number(header[2] ?? 1), newLine = Number(header[3]), newLeft = Number(header[4] ?? 1);
    if (![oldLine, oldLeft, newLine, newLeft, oldLine + oldLeft, newLine + newLeft].every(Number.isSafeInteger) ||
        oldLeft > 0 && oldLine < 1 || newLeft > 0 && newLine < 1) continue;
    const hunk = ++id, pending: Array<[number, DiffLineAnchor[]]> = [];
    let end = i + 1;
    for (; end < rows.length && (oldLeft || newLeft); end++) {
      const marker = rows[end][0];
      if (rows[end].replace(/\r$/, '') === '\\ No newline at end of file') continue;
      if (![' ', '-', '+'].includes(marker)) break;
      const lineAnchors: DiffLineAnchor[] = [];
      if (marker !== '+') {
        if (--oldLeft < 0) break;
        if (previous) lineAnchors.push({ path: previous, line: oldLine, side: 'old', hunk });
        oldLine++;
      }
      if (marker !== '-') {
        if (--newLeft < 0) break;
        if (next) lineAnchors.push({ path: next, line: newLine, side: 'new', hunk });
        newLine++;
      }
      pending.push([end, lineAnchors]);
    }
    if (oldLeft === 0 && newLeft === 0) for (const [row, choices] of pending) if (choices.length) anchors.set(row, choices);
    i = end - 1;
  }
  return { rows, anchors };
}

export function reviewAnchor(start: DiffLineAnchor, end: DiffLineAnchor): ReviewAnchor | undefined {
  if (start.path !== end.path || start.side !== end.side || start.hunk !== end.hunk) return;
  return { path: start.path, side: start.side, start_line: Math.min(start.line, end.line), end_line: Math.max(start.line, end.line) };
}
