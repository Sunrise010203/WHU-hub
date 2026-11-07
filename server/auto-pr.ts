import type { AutoPrReopenRequest, AutoPrResult, AutoPrState, PullRequest, Repository } from '../shared/contracts';
import { mapPull } from './collaboration';
import { PortalError, validCommit, validRef, type Identity } from './domain';
import type { GiteaAdapter } from './gitea';
import { appendGitChanges, gitAppendAvailable, type GitAppendConfig } from './git-append';
import { publishWebChanges, validateWebChange, type WebChangeAudit } from './web-changes';

type Access = () => Promise<{ identity: Identity; repo: Repository }>;
const conflict = () => new PortalError(409, 'AUTO_PR_CHANGED', '自动审核分支或项目状态已变化，请刷新后核对。');
const invalid = () => new PortalError(400, 'INVALID_AUTO_PR', '自动审核提交参数无效。');
function draftBranch(identity: Identity): string {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}$/.test(identity.user.login)) throw invalid();
  return validRef(`auto-pr/${identity.user.login}`);
}
function writable(repo: Repository) {
  if (!repo.permissions.write) throw new PortalError(403, 'INSUFFICIENT_PERMISSION', '此操作需要项目写入权限。');
  if (repo.archived || repo.empty || repo.pullsEnabled === false) throw new PortalError(422, 'REPOSITORY_READ_ONLY', '项目为空、已归档或未启用审核。');
}
function context(initial: Awaited<ReturnType<Access>>, access: Access) {
  const id = initial.identity.user.id, repoId = initial.repo.id, owner = initial.repo.owner, name = initial.repo.name, login = initial.identity.user.login, defaultBranch = initial.repo.defaultBranch;
  const root = `/api/v1/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`;
  const fresh = async () => {
    const current = await access();
    if (current.identity.user.id !== id || current.identity.user.login !== login || current.repo.id !== repoId || current.repo.owner !== owner || current.repo.name !== name || current.repo.defaultBranch !== defaultBranch || !current.repo.permissions.read) throw conflict();
    return current;
  };
  return { root, fresh };
}
export function mapAutoPr(raw: unknown, branch: string): PullRequest {
  const pull = mapPull(raw), label = (raw as { head?: { label?: unknown } }).head?.label;
  // Gitea substitutes its retained PR ref when the original branch has been deleted.
  return pull.head === `refs/pull/${pull.number}/head` && label === branch ? { ...pull, head: branch } : pull;
}
export async function readAutoPr(adapter: GiteaAdapter, access: Access, config?: GitAppendConfig): Promise<AutoPrState> {
  const initial = await access(), { repo, identity } = initial, { root, fresh } = context(initial, access), branch = draftBranch(identity);
  let draftSha: string | null = null;
  try {
    const { data } = await adapter.request<{ name: string; commit: { id: string } }>(`${root}/branches/${encodeURIComponent(branch)}`, identity);
    if (data.name !== branch) throw conflict(); draftSha = validCommit(data.commit?.id);
  } catch (e) { if (!(e instanceof PortalError && e.status === 404)) throw e; }
  const matches: PullRequest[] = [];
  for (let page = 1; ; page++) {
    if (page > 10) throw new PortalError(422, 'AUTO_PR_LIST_LIMIT', '审核记录过多，无法安全确认自动分支状态，请使用原生代码服务。');
    const { data } = await adapter.request<unknown[]>(`${root}/pulls?state=all&limit=50&page=${page}`, identity);
    if (!Array.isArray(data) || data.length > 50) throw new PortalError(502, 'INVALID_PULL_RESPONSE', '代码服务返回了无效的审核列表。');
    for (const raw of data) {
      const source = raw as { head?: { ref?: unknown; label?: unknown } } | null;
      if (source?.head?.ref !== branch && source?.head?.label !== branch) continue;
      const pull = mapAutoPr(raw, branch);
      if (pull.head !== branch || pull.headRepoId !== repo.id || pull.baseRepoId !== repo.id || pull.author.id !== identity.user.id || pull.base !== repo.defaultBranch) throw conflict();
      matches.push(pull);
    }
    if (data.length < 50) break;
  }
  const open = matches.filter(pull => pull.state === 'open');
  if (open.length > 1 || open.length && (!draftSha || open[0].headSha !== draftSha)) throw conflict();
  const pull = open[0] || matches.reduce<PullRequest | null>((latest, pull) => !latest || pull.number > latest.number ? pull : latest, null);
  const appendSupported = (!pull && !draftSha || open.length > 0) && await gitAppendAvailable(adapter, identity, repo, config);
  const current = await fresh();
  return { branch, draftSha, pull, state: open.length ? 'open' : pull ? 'closed' : draftSha ? 'orphaned' : 'none', appendSupported: appendSupported && current.repo.permissions.write && !current.repo.archived && !current.repo.empty && current.repo.pullsEnabled !== false };
}

export async function reopenAutoPr(adapter: GiteaAdapter, raw: unknown, access: Access, audit?: WebChangeAudit, config?: GitAppendConfig): Promise<AutoPrState> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || Object.keys(raw).some(key => !['number', 'baseBranch', 'baseSha', 'draftSha', 'confirm'].includes(key))) throw invalid();
  const value = raw as Record<string, unknown>;
  if (value.confirm !== true || typeof value.number !== 'number' || !Number.isSafeInteger(value.number) || value.number <= 0) throw invalid();
  let input: AutoPrReopenRequest;
  try { input = { number: value.number, baseBranch: validRef(value.baseBranch), baseSha: validCommit(value.baseSha), draftSha: validCommit(value.draftSha), confirm: true }; } catch { throw invalid(); }
  const initial = await access(), { repo, identity } = initial, { root, fresh } = context(initial, access), branch = draftBranch(identity);
  writable(repo);
  if (input.baseBranch !== repo.defaultBranch) throw conflict();
  const recovery = () => new PortalError(409, 'AUTO_PR_RECOVERY_REQUIRED', '当前没有可重新打开的未合并自动审核，请核对原审核和分支。');
  const samePull = (pull: PullRequest, state: 'closed' | 'open') => pull.number === input.number && pull.state === state && !pull.merged && pull.author.id === identity.user.id && pull.author.login === identity.user.login && pull.baseRepoId === repo.id && pull.headRepoId === repo.id && pull.base === input.baseBranch && pull.head === branch && pull.baseSha === input.baseSha && pull.headSha === input.draftSha;
  const head = async (name: string) => {
    const { data } = await adapter.request<{ name: string; commit: { id: string } }>(`${root}/branches/${encodeURIComponent(name)}`, identity);
    if (data.name !== name) throw conflict();
    return validCommit(data.commit?.id);
  };
  const check = async (state: 'closed' | 'open', capability?: GitAppendConfig) => {
    const current = await readAutoPr(adapter, fresh, capability);
    if (!current.pull || !current.draftSha || current.state === 'orphaned' || current.pull.merged) throw recovery();
    if (current.draftSha !== input.draftSha) throw new PortalError(409, 'STALE_DRAFT', '草稿版本已变化，请刷新并重新核对修改。');
    if (await head(input.baseBranch) !== input.baseSha) throw new PortalError(409, 'STALE_BASE', '基线版本已变化，请刷新并重新核对修改。');
    if (current.state !== state || !samePull(current.pull, state)) throw conflict();
    const pull = mapPull((await adapter.request(`${root}/pulls/${input.number}`, identity)).data);
    if (!samePull(pull, state)) throw conflict();
    if (await head(branch) !== input.draftSha) throw new PortalError(409, 'STALE_DRAFT', '草稿版本已变化，请刷新并重新核对修改。');
    writable((await fresh()).repo);
    return current;
  };
  const detail = JSON.stringify({ branch, number: input.number });
  const note = (event: string) => audit?.(event, repo.id, identity.user.id, input.draftSha, detail);
  await check('closed');
  note('auto-pr.reopen.started');
  await check('closed');
  try {
    // Native PR metadata has no expected-SHA CAS. Never write files/refs or retry this PATCH.
    const { data } = await adapter.request(`${root}/pulls/${input.number}`, identity, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ state: 'open' }) });
    if (!samePull(mapPull(data), 'open')) throw conflict();
    const result = await check('open', config);
    note('auto-pr.reopen.completed');
    return result;
  } catch {
    try { note('auto-pr.reopen.uncertain'); } catch { /* Do not hide an uncertain state change behind an audit error. */ }
    throw new PortalError(503, 'AUTO_PR_REOPEN_OUTCOME_UNKNOWN', '重新打开审核的结果待核对，请检查原审核，不要自动重试或关闭审核。');
  }
}

export async function publishAutoPr(adapter: GiteaAdapter, raw: unknown, access: Access, audit?: WebChangeAudit, config?: GitAppendConfig): Promise<AutoPrResult> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || Object.keys(raw).some(key => !['baseBranch', 'baseSha', 'draftSha', 'message', 'files'].includes(key))) throw invalid();
  const value = raw as Record<string, unknown>;
  if (value.draftSha !== null) { try { validCommit(value.draftSha); } catch { throw invalid(); } }
  const initial = await access(), { repo, identity } = initial, { root, fresh } = context(initial, access);
  writable(repo);
  const input = validateWebChange({ baseBranch: value.baseBranch, baseSha: value.baseSha, newBranch: draftBranch(identity), message: value.message, files: value.files });
  if (input.baseBranch !== repo.defaultBranch || input.message.length > 200) throw invalid();
  const state = await readAutoPr(adapter, fresh);
  if (state.draftSha !== (value.draftSha === null ? null : validCommit(value.draftSha))) throw new PortalError(409, 'STALE_DRAFT', '草稿版本已变化，请刷新并重新核对修改。');
  if (state.state === 'open') {
    if (!config) throw new PortalError(503, 'AUTO_PR_APPEND_UNAVAILABLE', '当前环境未启用安全追加，请在已有审核分支中使用 Git 提交，不要重复创建分支。');
    const pullNumber = state.pull!.number;
    const samePull = (current: AutoPrState, sha: string) => current.state === 'open' && current.pull?.number === pullNumber && current.branch === state.branch && current.draftSha === sha && current.pull.headSha === sha && current.pull.baseSha === input.baseSha;
    if (state.pull!.baseSha !== input.baseSha) throw new PortalError(409, 'STALE_BASE', '基线版本已变化，请刷新并重新核对修改。');
    const change = await appendGitChanges(adapter, { branch: state.branch, expectedSha: state.draftSha!, baseBranch: input.baseBranch, baseSha: input.baseSha, message: input.message, files: input.files }, fresh, async () => {
      const current = await readAutoPr(adapter, fresh);
      writable((await fresh()).repo);
      if (!samePull(current, state.draftSha!)) throw conflict();
    }, config, audit);
    try {
      const verified = await readAutoPr(adapter, fresh);
      writable((await fresh()).repo);
      if (!samePull(verified, change.commitSha)) throw conflict();
      return { change, pull: verified.pull!, appendSupported: true };
    } catch {
      try { audit?.('auto-pr.append.uncertain', repo.id, identity.user.id, change.commitSha, change.branch); } catch { /* Preserve the completed push's uncertainty. */ }
      throw new PortalError(503, 'WRITE_OUTCOME_UNKNOWN', '追加已推送，但原审核状态待核对；请检查原分支和原审核，不要自动重试。');
    }
  }
  if (state.state !== 'none') throw new PortalError(409, 'AUTO_PR_RECOVERY_REQUIRED', '自动分支已有提交或历史审核，请先在原生代码服务核对，不会创建替代分支。');
  const change = await publishWebChanges(adapter, input, async () => { const current = await fresh(); writable(current.repo); return current; }, audit);
  try {
    writable((await fresh()).repo);
    audit?.('auto-pr.started', repo.id, identity.user.id, change.commitSha, change.branch);
    const { data } = await adapter.request(`${root}/pulls`, identity, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ base: input.baseBranch, head: change.branch, title: input.message, body: '' }) });
    const pull = mapPull(data);
    if (pull.state !== 'open' || pull.merged || pull.baseRepoId !== repo.id || pull.headRepoId !== repo.id || pull.base !== input.baseBranch || pull.baseSha !== input.baseSha || pull.head !== change.branch || pull.headSha !== change.commitSha || pull.author.id !== identity.user.id) throw conflict();
    const verified = await readAutoPr(adapter, fresh, config);
    writable((await fresh()).repo);
    if (verified.state !== 'open' || verified.pull?.number !== pull.number || verified.draftSha !== change.commitSha) throw conflict();
    audit?.('auto-pr.created', repo.id, identity.user.id, change.commitSha, change.branch);
    return { change, pull, appendSupported: verified.appendSupported };
  } catch {
    try { audit?.('auto-pr.uncertain', repo.id, identity.user.id, change.commitSha, change.branch); } catch { /* Never hide an uncertain write behind an audit failure. */ }
    throw new PortalError(503, 'AUTO_PR_OUTCOME_UNKNOWN', '文件已提交，但审核创建结果待核对；请检查自动分支与已有审核，不要自动重试。');
  }
}
