import { extname, posix } from 'node:path';
import { pagesLimits } from '../shared/campus';
import { PortalError, validPath, type Identity, type ProjectSnapshot, type RepositoryAdapter } from './domain';

export const pagesFileBytes = pagesLimits.fileMiB * 1024 ** 2, pagesSiteBytes = pagesLimits.siteMiB * 1024 ** 2;
export const sizeGuidance = `单文件上限 ${pagesLimits.fileMiB} MiB，站点合计上限 ${pagesLimits.siteMiB} MiB，请删减静态资源后重试。`;
export type StaticFile = { path: string; mime: string; bytes: Buffer };

export const pagesMime: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.txt': 'text/plain; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.gif': 'image/gif', '.webp': 'image/webp', '.avif': 'image/avif', '.ico': 'image/x-icon', '.woff': 'font/woff', '.woff2': 'font/woff2', '.wasm': 'application/wasm',
};
export function staticPath(path: string) {
  validPath(path, false);
  if (path.split('/').some(part => part.startsWith('.') || /^(?:node_modules|secrets?|credentials?|keys?)$/i.test(part)) || /(?:secret|credential|private[._-]?key)/i.test(path) || !pagesMime[extname(path).toLowerCase()]) throw new PortalError(400, 'UNSAFE_STATIC_FILE', `静态目录包含不支持或敏感的文件：${path}。请仅选择网页发布目录。`);
  return path;
}
export function staticDirectory(value: unknown) {
  const directory = validPath(value);
  if (directory.split('/').some(part => part.startsWith('.') || /^(?:node_modules|secrets?|credentials?|keys?)$/i.test(part))) throw new PortalError(400, 'UNSAFE_STATIC_DIRECTORY', '不能发布隐藏、依赖或敏感目录。');
  return directory;
}
const incomplete = () => new PortalError(413, 'SITE_TOO_LARGE', '无法完整读取静态文件清单，请选择文件较少且可完整读取的提交。');
function staticEntries(snapshot: ProjectSnapshot, directory: string) {
  const prefix = directory ? directory + '/' : '', entries = snapshot.entries.filter(entry => entry.type !== 'dir' && entry.path.startsWith(prefix));
  if (!entries.length) throw new PortalError(413, 'SITE_TOO_LARGE', '没有找到静态文件，请检查所选提交和目录。');
  if (entries.length > pagesLimits.files) throw new PortalError(413, 'SITE_TOO_LARGE', `发布目录最多包含 ${pagesLimits.files} 个文件，请删减静态资源后重试。`);
  const files: Array<{ path: string; source: string; size: number }> = []; let declared = 0;
  for (const entry of entries) {
    const relative = entry.path.slice(prefix.length);
    // Repository metadata is not a web asset. No Markdown/Jekyll build is performed.
    if (entry.type === 'file' && /^(?:\.nojekyll|\.gitignore|readme(?:\.md)?|license(?:\.md|\.txt)?)$/i.test(relative)) continue;
    const path = staticPath(relative);
    if (entry.type !== 'file') throw new PortalError(400, 'UNSAFE_STATIC_FILE', '静态目录不允许符号链接或子模块。');
    declared += entry.size;
    if (!Number.isSafeInteger(entry.size) || entry.size < 0 || entry.size > pagesFileBytes || declared > pagesSiteBytes) throw new PortalError(413, 'SITE_TOO_LARGE', sizeGuidance);
    files.push({ path, source: entry.path, size: entry.size });
  }
  if (!files.some(file => file.path === 'index.html')) throw new PortalError(400, 'INDEX_REQUIRED', '发布目录必须包含 index.html，请检查所选提交和目录。');
  return files;
}

export function staticCandidates(snapshot: ProjectSnapshot) {
  if (snapshot.truncated || snapshot.complete !== true || !snapshot.readBytes) throw incomplete();
  const directories: string[] = [];
  let guidance: string | undefined;
  for (const entry of snapshot.entries) {
    if (entry.type !== 'file' || posix.basename(entry.path) !== 'index.html') continue;
    const directory = entry.path.slice(0, -'index.html'.length).replace(/\/$/, '');
    try { staticEntries(snapshot, staticDirectory(directory)); directories.push(directory); }
    catch (error) { if (!(error instanceof PortalError)) throw error; guidance ??= error.message; }
  }
  return { directories: [...new Set(directories)].sort(), ...(directories.length ? {} : { guidance: guidance ?? '没有找到 index.html。请先提交网页文件或构建后的 dist，或改用从电脑发布。' }) };
}

export async function readStaticFiles(adapter: RepositoryAdapter, identity: Identity, id: number, commitSha: string, directory: string, complete = false) {
  const snapshot = await adapter.snapshot(identity, id, commitSha);
  if (snapshot.truncated || !snapshot.readBytes || complete && snapshot.complete !== true) throw incomplete();
  const files: StaticFile[] = []; let bytes = 0;
  for (const { path, source, size } of staticEntries(snapshot, directory)) {
    const data = await snapshot.readBytes(source, pagesFileBytes); bytes += Math.max(data.byteLength, size);
    if (data.byteLength > pagesFileBytes || bytes > pagesSiteBytes) throw new PortalError(413, 'SITE_TOO_LARGE', sizeGuidance);
    files.push({ path, mime: pagesMime[extname(path).toLowerCase()], bytes: data });
  }
  return { files, bytes };
}
