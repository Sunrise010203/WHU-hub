import { parseDocument } from 'yaml';
import { PortalError } from './domain';

const unsupported = () => new PortalError(422, 'UNSUPPORTED_ISSUE_TEMPLATE_FRONTMATTER', 'CRLF模板头必须是完整安全的单文档YAML，名称和描述为文本，提示为文本或文本数组。');

// Only repair the native fallback which still contains a CRLF frontmatter header.
// The original native row is kept separately by issueTemplates for revision proofs.
export function crlfMarkdownTemplate(raw: any): any {
  if (!raw || typeof raw.file_name !== 'string' || !/\.md$/i.test(raw.file_name) || raw.body !== null || typeof raw.content !== 'string' || !raw.content.startsWith('---\r\n')) return raw;
  const source: string = raw.content;
  if (Buffer.byteLength(source) > 32768) throw new PortalError(413, 'ISSUE_TEMPLATES_LIMIT', '完整CRLF模板超过32KiB容量限制。');
  if (Buffer.from(source).toString('utf8') !== source || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/.test(source)) throw new PortalError(502, 'INVALID_ISSUE_TEMPLATES', '代码服务未返回有效模板文本。');
  const rest = source.slice(5), close = /(?:^|\r?\n)---(?:\r?\n|$)/.exec(rest);
  if (!close) throw unsupported();
  let data: Map<string, unknown>;
  try {
    const doc = parseDocument(rest.slice(0, close.index).replaceAll('\r\n', '\n'), { schema: 'core', uniqueKeys: true, prettyErrors: false, stringKeys: true });
    if (doc.errors.length || doc.warnings.length) throw unsupported();
    data = doc.toJS({ mapAsMap: true, maxAliasCount: 0 });
    if (!(data instanceof Map)) throw unsupported();
  } catch { throw unsupported(); }
  const text = (key: string, optional = false) => { const v = data.get(key); if (optional && !data.has(key)) return ''; if (typeof v !== 'string') throw unsupported(); return v; };
  const hints = (key: string) => {
    if (!data.has(key)) return null;
    const v = data.get(key), rows = typeof v === 'string' ? v.split(',').map(s => s.trim()).filter(Boolean) : v;
    if (!Array.isArray(rows) || rows.some(s => typeof s !== 'string')) throw unsupported(); return rows;
  };
  return { ...raw, name: text('name'), about: text('about'), title: text('title', true), labels: hints('labels'), assignees: hints('assignees'), ref: 'refs/heads/' + text('ref', true), content: rest.slice(close.index + close[0].length) };
}
