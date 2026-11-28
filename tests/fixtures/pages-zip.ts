import { crc32, deflateRawSync } from 'node:zlib';

// Small deterministic ZIP fixture writer; production only reads archives.
export function gameZip(files: Array<{ name: string; data: string | Buffer; mode?: number; size?: number; crc?: number }>) {
  const body: Buffer[] = [], directory: Buffer[] = [];
  let offset = 0, directoryBytes = 0;
  for (const file of files) {
    const name = Buffer.from(file.name), data = Buffer.from(file.data), packed = deflateRawSync(data);
    const local = Buffer.alloc(30), entry = Buffer.alloc(46), sum = file.crc ?? crc32(data), size = file.size ?? data.length;
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4); local.writeUInt16LE(0x800, 6); local.writeUInt16LE(8, 8);
    local.writeUInt32LE(sum, 14); local.writeUInt32LE(packed.length, 18); local.writeUInt32LE(size, 22);
    local.writeUInt16LE(name.length, 26);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(0x314, 4); entry.writeUInt16LE(20, 6); entry.writeUInt16LE(0x800, 8); entry.writeUInt16LE(8, 10);
    entry.writeUInt32LE(sum, 16); entry.writeUInt32LE(packed.length, 20); entry.writeUInt32LE(size, 24);
    entry.writeUInt16LE(name.length, 28);
    entry.writeUInt32LE(((file.mode ?? (file.name.endsWith('/') ? 0o040755 : 0o100644)) << 16) >>> 0, 38);
    entry.writeUInt32LE(offset, 42);
    body.push(local, name, packed); directory.push(entry, name);
    offset += local.length + name.length + packed.length; directoryBytes += entry.length + name.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(directoryBytes, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...body, ...directory, end]);
}
