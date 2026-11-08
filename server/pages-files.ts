import { extname } from 'node:path';
import { PortalError, validPath, type Identity, type RepositoryAdapter } from './domain';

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
export async function readStaticFiles(adapter: RepositoryAdapter, identity: Identity, id: number, commitSha: string, directory: string) {
  const snapshot = await adapter.snapshot(identity, id, commitSha);
  if (snapshot.truncated || !snapshot.readBytes) throw new PortalError(413, 'SITE_TOO_LARGE', '无法完整读取静态文件清单。');
  const prefix = directory ? directory + '/' : '', entries = snapshot.entries.filter(entry => entry.type !== 'dir' && entry.path.startsWith(prefix));
  if (!entries.length || entries.length > 200) throw new PortalError(413, 'SITE_TOO_LARGE', '静态目录需包含 1 到 200 个文件。');
  const files: Array<{ path: string; mime: string; bytes: Buffer }> = []; let bytes = 0;
  for (const entry of entries) {
    const relative = entry.path.slice(prefix.length);
    // Repository metadata is not a web asset. No Markdown/Jekyll build is performed.
    if (entry.type === 'file' && /^(?:\.nojekyll|\.gitignore|readme(?:\.md)?|license(?:\.md|\.txt)?)$/i.test(relative)) continue;
    const path = staticPath(relative);
    if (entry.type !== 'file') throw new PortalError(400, 'UNSAFE_STATIC_FILE', '静态目录不允许符号链接或子模块。');
    if (!Number.isSafeInteger(entry.size) || entry.size < 0 || entry.size > 1024 * 1024 || bytes + entry.size > 5 * 1024 * 1024) throw new PortalError(413, 'SITE_TOO_LARGE', '单文件上限 1 MiB，站点合计上限 5 MiB。');
    const data = await snapshot.readBytes(entry.path); bytes += Math.max(data.byteLength, entry.size);
    if (data.byteLength > 1024 * 1024 || bytes > 5 * 1024 * 1024) throw new PortalError(413, 'SITE_TOO_LARGE', '静态文件实际大小超过限制。');
    files.push({ path, mime: pagesMime[extname(path).toLowerCase()], bytes: data });
  }
  if (!files.some(file => file.path === 'index.html')) throw new PortalError(400, 'INDEX_REQUIRED', '发布目录必须包含 index.html。');
  return { files, bytes };
}
