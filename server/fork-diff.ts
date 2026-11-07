import type { ForkPullDiff, Repository } from '../shared/contracts';
import { GiteaAdapter } from './gitea';
import { mapPull } from './collaboration';
import { MAX_FILE_BYTES, MAX_FILE_LINES, missing, PortalError, validCommit, type Identity } from './domain';
import { newName } from './refs';

type Access = (id: number) => Promise<{ identity: Identity; repo: Repository }>;
const invalid = () => new PortalError(400, 'INVALID_FORK_DIFF_REQUEST', '请提供准确的仓库编号和两个完整提交编号。');
const bad = () => new PortalError(502, 'INVALID_FORK_DIFF_RESPONSE', '代码服务未返回完整、有效的固定版本差异。');
const stale = () => new PortalError(409, 'STALE_FORK_DIFF', 'PR 身份或版本已变化，请刷新后重新查看差异。');
const unsupported = () => new PortalError(422, 'UNSUPPORTED_FORK_DIFF', '当前仅支持开放、未合并的直接 Fork PR 固定差异。');
export function forkDiffId(value: unknown): number {
  if (typeof value !== 'string' || !/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(Number(value))) throw invalid(); return Number(value);
}
export function validateForkDiff(raw: unknown): { headRepoId: number; base: string; head: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || Object.keys(raw).length !== 3 || Object.keys(raw).some(k => !['headRepoId', 'base', 'head'].includes(k))) throw invalid();
  const x = raw as Record<string, unknown>;
  try { return { headRepoId: forkDiffId(x.headRepoId), base: validCommit(x.base), head: validCommit(x.head) }; } catch { throw invalid(); }
}
export function forkDiffEnabled(env: NodeJS.ProcessEnv): boolean {
  if (env.WEB_FORK_DIFF_ENABLED && !['true', 'false'].includes(env.WEB_FORK_DIFF_ENABLED)) throw new Error('WEB_FORK_DIFF_ENABLED must be true or false'); return env.WEB_FORK_DIFF_ENABLED === 'true';
}
const rootOf = (repo: Repository) => `/api/v1/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}`;
const sameRepo = (a: Repository, b: Repository) => a.id === b.id && a.ownerId === b.ownerId && a.owner === b.owner && a.name === b.name && a.visibility === b.visibility && a.fork === b.fork && a.parentId === b.parentId;

function rawDiff(bytes: Buffer): string {
  if (bytes.length > MAX_FILE_BYTES) throw new PortalError(413, 'DIFF_TOO_LARGE', '差异超过 1 MiB 或20000行，门户不会显示截断结果。');
  let text: string; try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { throw bad(); }
  const lines = text.split('\n');
  if (lines.length > MAX_FILE_LINES) throw new PortalError(413, 'DIFF_TOO_LARGE', '差异超过 1 MiB 或20000行，门户不会显示截断结果。');
  if (!text) return text;
  if (!text.startsWith('diff --git ') || !text.endsWith('\n') || text.includes('\0')) throw bad();
  // Raw compare is unpaginated on the tested native version. Also reject incomplete hunks and non-diff diagnostics.
  let file = false, meaningful = false, old = 0, next = 0, hunk = false;
  for (const line of lines.slice(0, -1)) {
    if (hunk && line === '\\ No newline at end of file') continue;
    if (old || next) {
      if (line.startsWith(' ')) { old--; next--; } else if (line.startsWith('-')) old--; else if (line.startsWith('+')) next--; else throw bad();
      if (old < 0 || next < 0) throw bad(); continue;
    }
    if (line.startsWith('diff --git ')) { if (file && !meaningful) throw bad(); file = true; meaningful = false; hunk = false; continue; }
    const match = line.match(/^@@ -\d+(?:,(\d+))? \+\d+(?:,(\d+))? @@(?:.*)$/);
    if (match) { old = Number(match[1] ?? 1); next = Number(match[2] ?? 1); if (!Number.isSafeInteger(old) || !Number.isSafeInteger(next)) throw bad(); hunk = true; meaningful = true; continue; }
    hunk = false;
    if (/^(?:--- |\+\+\+ )/.test(line)) continue;
    if (/^(?:index |old mode |new mode |new file mode |deleted file mode |similarity index |dissimilarity index |rename from |rename to |copy from |copy to |Binary files .+ differ$)/.test(line)) { meaningful = true; continue; }
    throw bad();
  }
  if (old || next || !meaningful) throw bad(); return text;
}

export async function forkDiff(adapter: GiteaAdapter, id: number, number: number, input: ReturnType<typeof validateForkDiff>, access: Access): Promise<ForkPullDiff> {
  if (![id, number].every(x => Number.isSafeInteger(x) && x > 0)) throw invalid();
  const initial = await access(id), identity = initial.identity, actor = { id: identity.user.id, login: identity.user.login };
  const authorized = async (repoId: number) => {
    const current = await access(repoId);
    if (current.identity.user.id !== actor.id || current.identity.user.login !== actor.login || !current.repo.permissions.read) throw missing();
    if (current.repo.id !== repoId) throw bad(); return current.repo;
  };
  const shape = (repo: Repository) => { if (!Number.isSafeInteger(repo.ownerId) || repo.ownerId! <= 0 || !repo.owner || !repo.name || typeof repo.fork !== 'boolean') throw bad(); };
  const send = async <T>(repo: Repository, suffix: string) => (await adapter.request<T>(rootOf(repo) + suffix, identity)).data;
  const load = async () => {
    const target = await authorized(id), pr = mapPull(await send(target, `/pulls/${number}`));
    if (pr.number !== number || pr.baseRepoId !== id) throw bad();
    if (pr.headRepoId === id) throw unsupported();
    const source = await authorized(pr.headRepoId); shape(target); shape(source);
    if (source.fork !== true || source.parentId !== id || source.visibility !== target.visibility) throw missing();
    if (target.fork !== false) throw unsupported();
    try { newName(pr.base); newName(pr.head); } catch { throw unsupported(); }
    return { pr, target, source };
  };
  const start = await load(), { pr, target, source } = start;
  if (pr.state !== 'open' || pr.merged || target.empty || source.empty) throw unsupported();
  if (!sameRepo(initial.repo, target)) throw stale();
  if (input.headRepoId !== source.id || input.base !== pr.baseSha || input.head !== pr.headSha) throw stale();
  const branch = async (repo: Repository, name: string, sha: string) => {
    const value = await send<{ name: string; commit: { id: string } }>(repo, `/branches/${encodeURIComponent(name)}`);
    if (value?.name !== name || value.commit?.id !== sha) throw stale();
  };
  const branches = async () => { await branch(target, pr.base, input.base); await branch(source, pr.head, input.head); };
  const verify = async () => {
    const current = await load(), p = current.pr;
    if (!sameRepo(target, current.target) || !sameRepo(source, current.source) || p.headRepoId !== pr.headRepoId || p.base !== pr.base || p.head !== pr.head || p.baseSha !== input.base || p.headSha !== input.head || p.state !== 'open' || p.merged) throw stale();
  };
  await branches();
  for (const [repo, sha] of [[target, input.base], [source, input.head]] as const) {
    const commit = await send<{ sha: string }>(repo, `/git/commits/${sha}?stat=false&verification=false&files=false`); if (commit?.sha !== sha) throw bad();
  }
  await branches(); await verify();
  const response = await adapter.request<Buffer>(`${rootOf(target)}/compare/${input.base}...${input.head}?output=diff`, identity, {}, 'bytes');
  if (response.status !== 200 || !/^text\/plain(?:;|$)/i.test(response.headers.get('content-type') || '')) throw bad();
  const text = rawDiff(response.data);
  await branches(); await verify();
  // Last access includes portal-session validation. No content is returned if logout raced with retrieval.
  const finalTarget = await authorized(id), finalSource = await authorized(source.id);
  if (!sameRepo(target, finalTarget) || !sameRepo(source, finalSource)) throw stale();
  return { number, baseRepoId: id, headRepoId: source.id, baseBranch: pr.base, headBranch: pr.head, baseSha: input.base, headSha: input.head, comparison: 'three-dot', text };
}
