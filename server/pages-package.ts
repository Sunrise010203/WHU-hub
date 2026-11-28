import { extname } from 'node:path';
import { crc32 } from 'node:zlib';
import { fromBufferPromise, type Entry } from 'yauzl';
import { pagesLimits } from '../shared/campus';
import { PortalError } from './domain';
import { pagesFileBytes, pagesMime, pagesSiteBytes, sizeGuidance, staticPath, type StaticFile } from './pages-files';

export const pagesZipBytes = pagesSiteBytes + 1024 ** 2;
const invalidZip = () => new PortalError(400, 'INVALID_PAGES_ZIP', '无法读取 ZIP。请重新压缩游戏目录，不要加密或包含快捷方式。');
const tooLarge = () => new PortalError(413, 'SITE_TOO_LARGE', sizeGuidance);
const tooManyPaths = () => new PortalError(413, 'SITE_TOO_LARGE', 'ZIP 里的文件和目录条目过多，请精简后重试。');
const missingIndex = () => new PortalError(400, 'INDEX_REQUIRED', 'ZIP 根目录或唯一顶层文件夹中须包含 index.html。');

export async function readPagesPackage(format: 'html' | 'zip', body: Buffer) {
  if (format === 'html') {
    if (body.length > pagesFileBytes) throw tooLarge();
    try {
      if (!body.length || body.includes(0)) throw Error();
      new TextDecoder('utf-8', { fatal: true }).decode(body);
    } catch { throw new PortalError(400, 'INVALID_PAGES_HTML', '请上传非空的 UTF-8 HTML 文件。'); }
    return { files: [{ path: 'index.html', mime: pagesMime['.html'], bytes: body }], bytes: body.length };
  }
  if (body.length > pagesZipBytes) throw new PortalError(413, 'SITE_TOO_LARGE', 'ZIP 上传不能超过 21 MiB。');
  try {
    const zip = await fromBufferPromise(body, { lazyEntries: true, strictFileNames: true });
    try {
      if (zip.entryCount > 1000) throw tooManyPaths();
      const paths = new Map<string, { path: string; directory: boolean }>(), explicit = new Set<string>();
      const entries: Entry[] = [];
      let declared = 0;
      for await (const entry of zip.eachEntry()) {
        const directory = entry.fileName.endsWith('/'), name = directory ? entry.fileName.slice(0, -1) : entry.fileName;
        const mode = (entry.externalFileAttributes >>> 16) & 0o170000;
        if ((mode && mode !== (directory ? 0o040000 : 0o100000)) || entry.isEncrypted() || ![0, 8].includes(entry.compressionMethod) ||
          name.includes(':') || directory && entry.uncompressedSize !== 0) throw invalidZip();
        staticPath(directory ? name + '/index.html' : name);
        const parts = name.split('/');
        for (let depth = 1; depth <= parts.length; depth++) {
          const path = parts.slice(0, depth).join('/'), key = path.normalize('NFC').toLowerCase(), isDir = depth < parts.length || directory;
          const existing = paths.get(key);
          if (existing && (existing.path !== path || existing.directory !== isDir) || depth === parts.length && explicit.has(key)) throw invalidZip();
          if (!existing) {
            // Implicit parents count too, so a small central directory cannot grow the path index without bound.
            if (paths.size >= 1000) throw tooManyPaths();
            paths.set(key, { path, directory: isDir });
          }
          if (depth === parts.length) explicit.add(key);
        }
        if (directory) continue;
        declared += entry.uncompressedSize;
        if (entry.uncompressedSize > pagesFileBytes || declared > pagesSiteBytes) throw tooLarge();
        if (entries.length >= pagesLimits.files) throw new PortalError(413, 'SITE_TOO_LARGE', `发布目录最多包含 ${pagesLimits.files} 个文件。`);
        entries.push(entry);
      }
      const folder = entries[0]?.fileName.split('/')[0] + '/';
      const prefix = entries.some(entry => entry.fileName === 'index.html') ? '' :
        entries.every(entry => entry.fileName.startsWith(folder)) && entries.some(entry => entry.fileName === folder + 'index.html') ? folder : null;
      if (prefix === null) throw missingIndex();
      let bytes = 0;
      const files: StaticFile[] = [];
      for (const entry of entries) {
        const path = entry.fileName.slice(prefix.length), data = Buffer.allocUnsafe(entry.uncompressedSize);
        let offset = 0, checksum = 0;
        for await (const chunk of await zip.openReadStreamPromise(entry)) {
          if (offset + chunk.length > pagesFileBytes || bytes + chunk.length > pagesSiteBytes) throw tooLarge();
          if (offset + chunk.length > data.length) throw invalidZip();
          checksum = crc32(chunk, checksum);
          chunk.copy(data, offset); offset += chunk.length; bytes += chunk.length;
        }
        if (offset !== data.length || checksum !== entry.crc32) throw invalidZip();
        files.push({ path, mime: pagesMime[extname(path).toLowerCase()], bytes: data });
      }
      return { files, bytes };
    } finally { zip.close(); }
  } catch (error) { if (error instanceof PortalError) throw error; throw invalidZip(); }
}
