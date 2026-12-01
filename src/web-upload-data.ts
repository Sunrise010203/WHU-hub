import type { FileResponse, FixedTreeResponse, Repository, TreeEntry, TreeResponse, WebChange } from '../shared/contracts';
import { API, request } from './api';
import { EMPTY_WEB_BASE, WEB_FILE_BYTES as FILE_LIMIT, WEB_FILE_COUNT as COUNT_LIMIT, WEB_TOTAL_BYTES as TOTAL_LIMIT } from '../shared/web-edit';

export { FILE_LIMIT, COUNT_LIMIT, TOTAL_LIMIT };
type BinaryDraft = { contentBase64: string; size: number };
export type DraftFile = { key: string; path: string; content: string; remove: boolean; editing?: boolean; binary?: BinaryDraft };
export type PreviewFile = { key: string; change: WebChange; before: string; conflict: boolean; binary?: BinaryDraft };
export const bytes = (text: string) => new TextEncoder().encode(text).length;
export const draftBytes = (file: DraftFile) => file.remove ? 0 : file.binary?.size ?? bytes(file.content);
export const ignoredPath = (path: string) => path.split('/').some(part => ['node_modules', '__pycache__', '.DS_Store', '.git'].includes(part));
export function validatePath(path: string) {
  const parts = path.split('/');
  if (!path || path.length > 2048 || path !== path.normalize('NFC') || /[\\\x00-\x1f\x7f<>:"|?*]/.test(path) || parts.some(p => !p || p === '.' || p === '..' || /[. ]$/.test(p) || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(p) || /^\.git$|^git~\d+$|^\.gitmodules$/i.test(p)) || /^(\.github|\.gitea|\.forgejo)\/workflows\//i.test(path)) throw Error(`不支持的文件路径：${path || '空路径'}`);
}
export async function decodeUpload(file: File, path = file.webkitRelativePath || file.name): Promise<DraftFile> {
  validatePath(path);
  if (file.size > FILE_LIMIT) throw Error(`${path} 超过 48 KiB`);
  const buffer = await file.arrayBuffer();
  let content: string;
  try { content = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(buffer); } catch { throw Error(`${path} 不是 UTF-8 文本`); }
  // Windows can identify .ts source as an MPEG transport stream. Only exempt
  // those ambiguous MIME values after strict UTF-8 decoding, never binary data.
  const typeScriptMime = /\.ts$/i.test(path) && ['video/vnd.dlna.mpeg-tts', 'video/mp2t'].includes(file.type);
  if (content.includes('\0') || /^(image|audio|video)\//.test(file.type) && !typeScriptMime) throw Error(`${path} 暂不支持网页上传，请使用 Git`);
  return { key: crypto.randomUUID(), path, content, remove: false };
}
export async function dropFiles(transfer: DataTransfer): Promise<File[]> {
  const output: File[] = [];
  let visited = 0;
  async function walk(entry: FileSystemEntry, prefix: string) {
    if (++visited > 2000) throw Error('目录条目过多，请只选择需要修改的文件。');
    const path = prefix + entry.name;
    if (ignoredPath(path)) return;
    if (entry.isFile) {
      const file = await new Promise<File>((resolve, reject) => (entry as FileSystemFileEntry).file(resolve, reject));
      Object.defineProperty(file, 'webkitRelativePath', { value: path }); output.push(file);
    } else {
      const reader = (entry as FileSystemDirectoryEntry).createReader();
      for (;;) { const entries = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject)); if (!entries.length) break; for (const child of entries) await walk(child, path + '/'); }
    }
    if (output.length > 200) throw Error('选择文件过多，请缩小范围后重新选择。');
  }
  const entries = Array.from(transfer.items).filter(item => item.kind === 'file').map(item => item.webkitGetAsEntry?.());
  if (entries.length && entries.every(Boolean)) for (const entry of entries) await walk(entry!, '');
  else output.push(...Array.from(transfer.files));
  return output;
}
export async function readSnapshot(repo: Repository, ref: string) {
  const root = await request<TreeResponse>(`${API}/repos/${repo.id}/tree?${new URLSearchParams({ ref, path: '' })}`);
  if (!/^[a-f0-9]{40}$/i.test(root.commitSha)) throw Error('无法确认完整基线版本，请重新读取。');
  const snapshot = await request<FixedTreeResponse>(`${API}/repos/${repo.id}/fixed-tree?${new URLSearchParams({ commit: root.commitSha })}`);
  if (snapshot.commitSha !== root.commitSha || snapshot.complete !== true || !Array.isArray(snapshot.entries)) throw Error('目录版本不一致或清单不完整，请重新读取。');
  const entries = new Map<string, TreeEntry>();
  for (const entry of snapshot.entries) {
    if (entries.has(entry.path)) throw Error('目录返回了重复路径，无法确认完整版本。');
    entries.set(entry.path, entry);
    if (entries.size >= 1000) throw Error('完整目录超过当前网页修改范围，请使用 Git。');
  }
  return { sha: root.commitSha, entries };
}
export async function previewFiles(repo: Repository, sha: string, entries: Map<string, TreeEntry>, drafts: DraftFile[]): Promise<PreviewFile[]> {
  if (!drafts.length || drafts.length > COUNT_LIMIT) throw Error('一次提交需要 1–8 个文件。');
  const paths = new Set<string>(), spelling = new Map<string, string>(); let total = 0, oldTotal = 0;
  const existing = new Map([...entries.values()].map(entry => [entry.path.toLowerCase(), entry]));
  const results: PreviewFile[] = [];
  for (const file of drafts) {
    validatePath(file.path);
    const path = file.path.toLowerCase();
    if (paths.has(path) || [...paths].some(p => p.startsWith(path + '/') || path.startsWith(p + '/'))) throw Error('文件路径重复或存在文件/目录冲突。');
    paths.add(path);
    const parts = file.path.split('/');
    for (let depth = 1; depth <= parts.length; depth++) {
      const prefix = parts.slice(0, depth).join('/'), key = prefix.toLowerCase(), known = spelling.get(key);
      const prior = existing.get(key);
      if (known && known !== prefix || prior && prior.path !== prefix) {
        throw Error('文件或目录路径存在大小写冲突。');
      }
      if (depth < parts.length && prior && prior.type !== 'dir') throw Error('目标路径的上级不是普通目录。');
      spelling.set(key, prefix);
    }
    const old = entries.get(file.path);
    if (old && old.type !== 'file') throw Error(`${file.path} 不是可修改的普通文件。`);
    if (file.remove && !old) throw Error(`无法删除不存在的文件：${file.path}`);
    let before = '';
    if (old && !file.binary) {
      if (old.size > FILE_LIMIT) throw Error(`${file.path} 的旧内容超过 48 KiB`);
      const data = await request<FileResponse>(`${API}/repos/${repo.id}/file?${new URLSearchParams({ commit: sha, path: file.path })}`);
      if (data.commitSha !== sha || data.path !== file.path || data.binary || data.truncated || data.content === null) throw Error(`${file.path} 不支持网页文本修改。`);
      before = data.content; oldTotal += bytes(before);
    }
    if (draftBytes(file) > FILE_LIMIT || (total += draftBytes(file)) > TOTAL_LIMIT || oldTotal > TOTAL_LIMIT) throw Error('新旧文件内容超出网页提交预算。');
    if (sha === EMPTY_WEB_BASE && (file.remove || old)) throw Error('空仓库首次提交只能新增文件。');
    results.push({ key: file.key, before, conflict: false, ...(file.binary && { binary: file.binary }), change: file.remove ? { operation: 'delete', path: file.path } : { operation: old ? 'update' : 'create', path: file.path, content: file.content } });
  }
  if (results.every(file => !file.binary && file.change.operation === 'update' && file.change.content === file.before)) throw Error('没有需要提交的修改。');
  return results;
}

export function lineDiff(before: string, after: string): Array<{ kind: 'same' | 'added' | 'removed'; text: string; noNewline?: boolean }> {
  // Keep terminators in comparison keys, without inventing an extra blank line
  // for an ordinary terminal LF. EOF newline changes must remain visible.
  const a = before.match(/[^\n]*\n|[^\n]+$/g) || [], b = after.match(/[^\n]*\n|[^\n]+$/g) || [];
  let prefix = 0, suffix = 0;
  while (prefix < a.length && prefix < b.length && a[prefix] === b[prefix]) prefix++;
  while (suffix < a.length - prefix && suffix < b.length - prefix && a[a.length - 1 - suffix] === b[b.length - 1 - suffix]) suffix++;
  const left = a.slice(prefix, a.length - suffix), right = b.slice(prefix, b.length - suffix);
  const output: ReturnType<typeof lineDiff> = a.slice(0, prefix).map(text => ({ kind: 'same', text }));
  // Bound memory for large files; a complete replacement remains an honest diff.
  if (left.length * right.length > 250_000) output.push(...left.map(text => ({ kind: 'removed' as const, text })), ...right.map(text => ({ kind: 'added' as const, text })));
  else {
    const matrix = Array.from({ length: left.length + 1 }, () => new Uint16Array(right.length + 1));
    for (let i = left.length - 1; i >= 0; i--) for (let j = right.length - 1; j >= 0; j--) matrix[i][j] = left[i] === right[j] ? 1 + matrix[i + 1][j + 1] : Math.max(matrix[i + 1][j], matrix[i][j + 1]);
    let i = 0, j = 0;
    while (i < left.length || j < right.length) {
      if (i < left.length && j < right.length && left[i] === right[j]) { output.push({ kind: 'same', text: left[i++] }); j++; }
      else if (i < left.length && (j === right.length || matrix[i + 1][j] >= matrix[i][j + 1])) output.push({ kind: 'removed', text: left[i++] });
      else output.push({ kind: 'added', text: right[j++] });
    }
  }
  output.push(...a.slice(a.length - suffix).map(text => ({ kind: 'same' as const, text })));
  return output.map(line => ({ ...line, noNewline: !line.text.endsWith('\n'), text: line.text.endsWith('\n') ? line.text.slice(0, -1) : line.text }));
}
