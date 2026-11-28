import { realpathSync, type Stats } from 'node:fs';
import { realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import { missing } from './domain';

export function staticFileGuard(root: string) {
  const publicRoot = realpathSync(root);
  return async (file: string, selected: Stats) => {
    try {
      if (!selected.isFile() || selected.nlink !== 1) throw missing();
      const actual = await realpath(file), relative = path.relative(publicRoot, actual);
      if (!relative || path.isAbsolute(relative) || relative.split(path.sep).some(part => part.startsWith('.'))) throw missing();
      const current = await stat(actual);
      if (!current.isFile() || current.nlink !== 1 || current.dev !== selected.dev || current.ino !== selected.ino) throw missing();
    } catch { throw missing(); }
  };
}
