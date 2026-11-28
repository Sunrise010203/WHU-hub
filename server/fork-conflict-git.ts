import type { ForkConflict, ForkConflictChoice, ForkConflictEntry } from '../shared/fork-conflict-resolution';
import { PortalError, validPath } from './domain';
import type { BareGit } from './git-process';
import { prepareForkSyncGit } from './fork-sync-git';

const bad = () => new PortalError(502, 'INVALID_FORK_CONFLICT_GIT', '冲突对象或Git结果无效。');
const invalid = () => new PortalError(400, 'INVALID_FORK_CONFLICT_CHOICE', '请对每个冲突路径提供唯一、准确的明确选择。');
const limit = () => new PortalError(413, 'FORK_CONFLICT_LIMIT', '冲突集合或内容超过安全计算预算。');
const modes = ['100644', '100755', '120000', '160000'];
const sha = (s: string) => { if (!/^(?!0{40}$)[a-f0-9]{40}$/.test(s)) throw bad(); return s; };
function pathOf(raw: unknown): string {
  try { const p = validPath(raw, false); if (Buffer.from(p).toString('utf8') !== p || Buffer.byteLength(p) > 4096 || p.split('/').some(x => x.toLowerCase() === '.git')) throw invalid(); return p; } catch { throw invalid(); }
}
export function validateForkConflictChoices(raw: unknown): ForkConflictChoice[] {
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > 32) throw invalid();
  let bytes = 0;
  const choices = raw.map(x => {
    if (!x || typeof x !== 'object' || Array.isArray(x)) throw invalid();
    const path = pathOf(x.path), keys = x.action === 'content' ? ['path', 'action', 'mode', 'contentBase64'] : ['path', 'action'];
    if (Object.keys(x).length !== keys.length || Object.keys(x).some(k => !keys.includes(k))) throw invalid();
    if (x.action === 'content') {
      if (!['100644', '100755'].includes(x.mode) || typeof x.contentBase64 !== 'string' || x.contentBase64.length > 87384) throw invalid();
      const body = Buffer.from(x.contentBase64, 'base64');
      if (body.toString('base64') !== x.contentBase64 || body.length > 65536 || (bytes += body.length) > 262144) throw invalid();
      return { path, action: 'content', mode: x.mode, contentBase64: x.contentBase64 } as ForkConflictChoice;
    }
    if (!['base', 'fork', 'upstream', 'delete'].includes(x.action)) throw invalid();
    return { path, action: x.action } as ForkConflictChoice;
  });
  if (new Set(choices.map(c => c.path)).size !== choices.length) throw invalid();
  return choices.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
}
const run = (git: BareGit, args: string[], input?: Buffer) => git.run(['--no-lazy-fetch', ...args], input);
const ok = async (git: BareGit, args: string[], input?: Buffer) => { const r = await run(git, args, input); if (r.code !== 0) throw bad(); return r.out; };
function records(bytes: Buffer): string[] {
  let text: string; try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { throw bad(); }
  if (!text.endsWith('\0')) throw bad(); return text.slice(0, -1).split('\0');
}
async function inspect(git: BareGit, upstream: string, fork: string) {
  // This also proves the full input graph/object budgets and overrides attributes.
  if ((await prepareForkSyncGit(git, upstream, fork)).state !== 'conflict') throw new PortalError(422, 'FORK_CONFLICT_NOT_PRESENT', '所选版本没有需要明确解决的冲突。');
  const merged = await run(git, ['-c', 'merge.default=text', '-c', 'merge.renames=false', '-c', 'merge.directoryRenames=false', '-c', 'merge.renormalize=false', 'merge-tree', '--write-tree', '--no-messages', '-z', fork, upstream]);
  if (merged.code !== 1) throw bad();
  const rows = records(merged.out), markerTree = sha(rows.shift()!), conflicts = new Map<string, ForkConflict>(); let total = 0;
  for (const row of rows) {
    const m = /^(100644|100755|120000|160000) ([a-f0-9]{40}) ([123])\t([\s\S]+)$/.exec(row); if (!m) throw bad();
    let path: string; try { path = pathOf(m[4]); } catch { throw bad(); }
    const side = ({ '1': 'base', '2': 'fork', '3': 'upstream' } as const)[m[3] as '1' | '2' | '3'];
    const conflict = conflicts.get(path) ?? { path }; if (conflict[side]) throw bad();
    const entry: ForkConflictEntry = { mode: m[1] as ForkConflictEntry['mode'], sha: sha(m[2]) };
    if (entry.mode !== '160000') {
      if ((await ok(git, ['cat-file', '-t', entry.sha])).toString().trim() !== 'blob') throw bad();
      const body = await ok(git, ['cat-file', 'blob', entry.sha]); if (body.length > 65536 || (total += body.length) > 524288) throw limit();
      entry.contentBase64 = body.toString('base64');
    }
    conflict[side] = entry; conflicts.set(path, conflict); if (conflicts.size > 32) throw limit();
  }
  if (!conflicts.size || (await ok(git, ['cat-file', '-t', markerTree])).toString().trim() !== 'tree') throw bad();
  return { markerTree, conflicts: [...conflicts.values()].sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0) };
}
export async function inspectForkConflicts(git: BareGit, upstream: string, fork: string): Promise<{ conflicts: ForkConflict[] }> {
  const { conflicts } = await inspect(git, upstream, fork); return { conflicts }; // No marker tree is a publishable candidate.
}
async function treeEntries(git: BareGit, tree: string) {
  const bytes = await ok(git, ['ls-tree', '-r', '-z', tree]), entries = new Map<string, { mode: string; sha: string }>();
  if (!bytes.length) return entries;
  for (const row of records(bytes)) {
    const m = /^(100644|100755|120000|160000) (blob|commit) ([a-f0-9]{40})\t([\s\S]+)$/.exec(row); if (!m || !modes.includes(m[1]) || (m[1] === '160000') !== (m[2] === 'commit')) throw bad();
    const path = pathOf(m[4]); if (entries.has(path)) throw bad(); entries.set(path, { mode: m[1], sha: sha(m[3]) }); if (entries.size > 4096) throw limit();
  }
  return entries;
}
export async function resolveForkConflicts(git: BareGit, upstream: string, fork: string, raw: unknown): Promise<{ treeSha: string }> {
  const choices = validateForkConflictChoices(raw), { markerTree, conflicts } = await inspect(git, upstream, fork);
  if (choices.length !== conflicts.length || choices.some((c, i) => c.path !== conflicts[i].path)) throw invalid();
  const expected = await treeEntries(git, markerTree);
  for (let i = 0; i < choices.length; i++) {
    const choice = choices[i]; expected.delete(choice.path);
    if (choice.action === 'delete') continue;
    if (choice.action === 'content') {
      const blob = sha((await ok(git, ['hash-object', '-w', '--no-filters', '--stdin'], Buffer.from(choice.contentBase64, 'base64'))).toString().trim());
      expected.set(choice.path, { mode: choice.mode, sha: blob });
    } else {
      const entry = conflicts[i][choice.action]; if (!entry) throw invalid(); expected.set(choice.path, { mode: entry.mode, sha: entry.sha });
    }
  }
  await ok(git, ['read-tree', '--empty']);
  const rows = [...expected].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([p, e]) => `${e.mode} ${e.sha}\t${p}\0`).join('');
  if (rows) await ok(git, ['-c', 'core.ignorecase=false', 'update-index', '-z', '--index-info'], Buffer.from(rows));
  const treeSha = sha((await ok(git, ['write-tree'])).toString().trim()), actual = await treeEntries(git, treeSha);
  if (actual.size !== expected.size || [...expected].some(([p, e]) => actual.get(p)?.mode !== e.mode || actual.get(p)?.sha !== e.sha)) throw bad();
  return { treeSha };
}
