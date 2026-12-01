import { crc32 } from 'node:zlib';
import { fromBufferPromise, type Entry } from 'yauzl';
import { WEB_FILE_BYTES, WEB_FILE_COUNT, WEB_TOTAL_BYTES, WEB_ZIP_BYTES, type WebZipFile } from '../shared/web-edit';
import { PortalError } from './domain';
import { editPath } from './web-changes';

const invalid = () => new PortalError(400, 'INVALID_WEB_ZIP', 'ZIP 格式、文件路径或文件类型不受支持。请重新压缩普通文件与目录。');
const overflow = () => new PortalError(413, 'WEB_ZIP_LIMIT', 'ZIP 最多包含 8 个文件，单个解压后 48 KiB，合计 192 KiB。');

export async function readWebZip(body: Buffer): Promise<{ files: WebZipFile[] }> {
  if (body.length > WEB_ZIP_BYTES) throw overflow();
  try {
    const zip = await fromBufferPromise(body, { strictFileNames: true, lazyEntries: true });
    try {
      if (zip.entryCount > 128) throw overflow();
      const paths = new Map<string, { name: string; directory: boolean }>(), seen = new Set<string>();
      const files: Entry[] = [];
      let declared = 0;
      for await (const entry of zip.eachEntry()) {
        const directory = entry.fileName.endsWith('/');
        const name = directory ? entry.fileName.slice(0, -1) : entry.fileName;
        const mode = (entry.externalFileAttributes >>> 16) & 0o170000;
        if (entry.isEncrypted() || ![0, 8].includes(entry.compressionMethod) ||
            mode && mode !== (directory ? 0o040000 : 0o100000) || directory && entry.uncompressedSize !== 0) throw invalid();
        editPath(directory ? name + '/placeholder' : name);
        const parts = name.split('/');
        if (parts.length > 32) throw overflow();
        for (let depth = 1; depth <= parts.length; depth++) {
          const prefix = parts.slice(0, depth).join('/'), normalized = prefix.toLowerCase();
          const isDir = depth < parts.length || directory, known = paths.get(normalized);
          if (known && (known.name !== prefix || known.directory !== isDir)) throw invalid();
          paths.set(normalized, { name: prefix, directory: isDir });
        }
        const key = name.toLowerCase();
        if (seen.has(key)) throw invalid();
        seen.add(key);
        if (directory) continue;
        declared += entry.uncompressedSize;
        if (files.length >= WEB_FILE_COUNT || declared > WEB_TOTAL_BYTES || entry.uncompressedSize > WEB_FILE_BYTES) throw overflow();
        files.push(entry);
      }
      if (!files.length) throw new PortalError(400, 'EMPTY_WEB_ZIP', 'ZIP 内没有可提交的文件。');
      let total = 0;
      const decoded: WebZipFile[] = [];
      for (const entry of files) {
        const data = Buffer.alloc(entry.uncompressedSize);
        let size = 0, checksum = 0;
        for await (const chunk of await zip.openReadStreamPromise(entry)) {
          if (chunk.length + size > data.length || chunk.length + total > WEB_TOTAL_BYTES) throw overflow();
          chunk.copy(data, size);
          size += chunk.length;
          total += chunk.length;
          checksum = crc32(chunk, checksum);
        }
        if (size !== data.length || checksum !== entry.crc32) throw invalid();
        const path = entry.fileName;
        try {
          if (data.includes(0)) throw invalid();
          decoded.push({ path, bytes: size, text: new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(data) });
        } catch { decoded.push({ path, bytes: size, contentBase64: data.toString('base64') }); }
      }
      return { files: decoded };
    } finally { zip.close(); }
  } catch (error) {
    if (error instanceof PortalError && error.code !== 'INVALID_CHANGE') throw error;
    throw invalid();
  }
}
