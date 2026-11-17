import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { PortalError } from './domain';
import type { BareGit } from './git-process';

export type ForkSyncGitPlan =
  | { state: 'identical' | 'fork-ahead' | 'fast-forward'; headSha: string }
  | { state: 'merge'; treeSha: string }
  | { state: 'conflict' };
const bad = () => new PortalError(502, 'INVALID_FORK_SYNC_GIT', '同步 Git 对象或运行结果无效。');
const unavailable = () => new PortalError(503, 'FORK_SYNC_GIT_UNAVAILABLE', '当前 Git 运行时不能安全计算同步结果。');
const limit = () => new PortalError(413, 'FORK_SYNC_GIT_LIMIT', '同步历史或对象超过安全计算预算。');
const incomplete = () => new PortalError(422, 'FORK_SYNC_GIT_INCOMPLETE', '同步所需对象不完整，未尝试自动下载或写入。');
const sha = (value: string) => { if (!/^(?!0{40}$)[a-f0-9]{40}$/.test(value)) throw bad(); return value; };

// Only call inside withBareGit after proving the two fixed refs/heads and current
// authorization. This creates local objects only: no fetch, checkout, commit or push.
export async function prepareForkSyncGit(git: BareGit, upstream: string, fork: string): Promise<ForkSyncGitPlan> {
  sha(upstream); sha(fork);
  const run = async (args: string[], input?: Buffer) => git.run(['--no-lazy-fetch', ...args], input);
  const ok = async (args: string[], input?: Buffer) => { const r = await run(args, input); if (r.code !== 0) throw unavailable(); return r.out.toString().trim(); };
  for (const head of new Set([upstream, fork])) if (await ok(['cat-file', '-t', head]) !== 'commit') throw bad();
  if (await ok(['rev-parse', '--is-shallow-repository']) !== 'false') throw limit();
  const commits = (await ok(['rev-list', '--max-count=4097', upstream, fork])).split('\n');
  if (commits.length > 4096) throw limit(); commits.forEach(sha);
  const objects = (await ok(['rev-list', '--objects', '--no-object-names', '--missing=print', upstream, fork])).split('\n');
  if (objects.some(id => id.startsWith('?'))) throw incomplete();
  if (objects.length > 4096) throw limit(); objects.forEach(sha);
  const sizes = (await ok(['cat-file', '--batch-check=%(objectname) %(objecttype) %(objectsize)'], Buffer.from(objects.join('\n') + '\n'))).split('\n');
  if (sizes.length !== objects.length) throw bad();
  let total = 0;
  for (let i = 0; i < sizes.length; i++) {
    const row = /^([a-f0-9]{40}) (commit|tree|blob) (0|[1-9]\d*)$/.exec(sizes[i]);
    if (!row || row[1] !== objects[i]) throw bad();
    const bytes = Number(row[3]); if (!Number.isSafeInteger(bytes) || row[2] === 'blob' && bytes > 65536 || (total += bytes) > 8 * 1024 * 1024) throw limit();
  }
  if (upstream === fork) return { state: 'identical', headSha: fork };
  const ancestor = async (a: string, b: string) => { const r = await run(['merge-base', '--is-ancestor', a, b]); if (![0, 1].includes(r.code)) throw unavailable(); return r.code === 0; };
  if (await ancestor(fork, upstream)) return { state: 'fast-forward', headSha: upstream };
  if (await ancestor(upstream, fork)) return { state: 'fork-ahead', headSha: fork };
  const bases = await run(['merge-base', '--all', fork, upstream]);
  if (bases.code === 1 && bases.out.length === 0) throw new PortalError(422, 'UNRELATED_FORK_HISTORY', '两个分支没有已证实的共同祖先，未计算合并。');
  if (bases.code !== 0) throw unavailable(); bases.out.toString().trim().split('\n').forEach(sha);
  // info/attributes has higher precedence than every committed .gitattributes,
  // including nested files. Never allow union/custom drivers to hide a conflict.
  // With renormalization disabled, no filters, encodings or worktree conversions run.
  await mkdir(join(git.directory, 'info'), { recursive: true });
  await writeFile(join(git.directory, 'info', 'attributes'), '* !merge !conflict-marker-size !filter !text !eol !working-tree-encoding\n');
  const merged = await run(['-c', 'merge.default=text', '-c', 'merge.renames=false', '-c', 'merge.directoryRenames=false', '-c', 'merge.renormalize=false', 'merge-tree', '--write-tree', '--no-messages', fork, upstream]);
  if (merged.code === 1) return { state: 'conflict' }; // Never expose the marker tree as a candidate.
  if (merged.code !== 0) throw unavailable();
  const treeSha = sha(merged.out.toString().trim());
  if (await ok(['cat-file', '-t', treeSha]) !== 'tree') throw bad();
  return { state: 'merge', treeSha };
}
