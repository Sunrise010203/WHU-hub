import type { AutoPrCycleRequest, AutoPrRecoverRequest, AutoPrResult, AutoPrState, PullRequest, Repository } from '../shared/contracts';
import { mapAutoPr, readAutoPr } from './auto-pr';
import { mapPull } from './collaboration';
import { PortalError, validCommit, validRef, type Identity } from './domain';
import type { GiteaAdapter } from './gitea';
import { appendGitChanges, type GitAppendConfig } from './git-append';
import { validateWebChange, type WebChangeAudit } from './web-changes';

type Access = () => Promise<{ identity: Identity; repo: Repository }>;
type Baseline = { baseBranch: string; baseSha: string; draftSha: string | null };
const invalid = () => new PortalError(400, 'INVALID_AUTO_PR', '自动审核恢复参数无效，请明确确认并核对版本。');
const changed = () => new PortalError(409, 'AUTO_PR_CHANGED', '自动审核状态已变化，请刷新并核对。');
const recoveryRequired = () => new PortalError(409, 'AUTO_PR_RECOVERY_REQUIRED', '该草稿不符合此恢复操作，请核对原审核和分支。');
const uncertain = () => new PortalError(503, 'AUTO_PR_OUTCOME_UNKNOWN', '文件或审核结果待核对，请检查固定草稿分支和审核列表，不要自动重试、删除或重置。');
function fields(raw: unknown, keys: string[]) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || Object.keys(raw).length !== keys.length || Object.keys(raw).some(key => !keys.includes(key))) throw invalid();
  const value = raw as Record<string, unknown>;
  if (value.confirm !== true) throw invalid();
  return value;
}
function baseline(value: Record<string, unknown>, nullable: boolean): Baseline {
  try { return { baseBranch: validRef(value.baseBranch), baseSha: validCommit(value.baseSha), draftSha: nullable && value.draftSha === null ? null : validCommit(value.draftSha) }; } catch { throw invalid(); }
}
async function lifecycle(adapter: GiteaAdapter, input: Baseline, access: Access) {
  const initial = await access(), repo = { ...initial.repo }, identity = { ...initial.identity, user: { ...initial.identity.user } };
  const root = `/api/v1/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}`;
  const fresh: Access = async () => {
    const current = await access();
    if (current.identity.user.id !== identity.user.id || current.identity.user.login !== identity.user.login || current.repo.id !== repo.id || current.repo.owner !== repo.owner || current.repo.name !== repo.name || current.repo.defaultBranch !== repo.defaultBranch) throw changed();
    if (!current.repo.permissions.read) throw new PortalError(404, 'NOT_FOUND', '项目不存在或无访问权限。');
    if (!current.repo.permissions.write) throw new PortalError(403, 'INSUFFICIENT_PERMISSION', '此操作需要项目写入权限。');
    if (current.repo.archived || current.repo.empty || current.repo.pullsEnabled === false) throw new PortalError(422, 'REPOSITORY_READ_ONLY', '项目当前不允许网页写入。');
    return current;
  };
  await fresh();
  if (input.baseBranch !== repo.defaultBranch) throw changed();
  const head = async (name: string) => {
    const { data } = await adapter.request<{ name: string; commit: { id: string } }>(`${root}/branches/${encodeURIComponent(name)}`, identity);
    if (data.name !== name) throw changed(); return validCommit(data.commit?.id);
  };
  const heads = async (branch: string, draft: string | null) => {
    if (await head(input.baseBranch) !== input.baseSha) throw new PortalError(409, 'STALE_BASE', '基线版本已变化，请刷新后核对。');
    let actual: string | null;
    try { actual = await head(branch); } catch (error) { if (!(error instanceof PortalError && error.status === 404)) throw error; actual = null; }
    if (actual !== draft) throw new PortalError(409, 'STALE_DRAFT', '草稿版本已变化，请刷新后核对。');
    await fresh();
  };
  const samePull = (pull: PullRequest, branch: string, sha: string) => pull.author.id === identity.user.id && pull.author.login === identity.user.login && pull.baseRepoId === repo.id && pull.headRepoId === repo.id && pull.base === input.baseBranch && pull.head === branch && pull.headSha === sha && pull.baseSha === input.baseSha && pull.state === 'open' && !pull.merged;
  const create = async (branch: string, sha: string, title: string, event: string, audit?: WebChangeAudit, config?: GitAppendConfig): Promise<AutoPrState> => {
    let number: number | undefined;
    const note = (suffix: string) => audit?.(`${event}.${suffix}`, repo.id, identity.user.id, sha, JSON.stringify({ branch, ...(number === undefined ? {} : { number }) }));
    try {
      const { data } = await adapter.request(`${root}/pulls`, identity, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ base: input.baseBranch, head: branch, title, body: '' }) });
      const pull = mapPull(data);
      if (!samePull(pull, branch, sha)) throw changed();
      number = pull.number;
      const result = await readAutoPr(adapter, fresh, config);
      if (result.state !== 'open' || result.draftSha !== sha || result.pull?.number !== pull.number || !samePull(result.pull, branch, sha)) throw changed();
      const detail = mapPull((await adapter.request(`${root}/pulls/${pull.number}`, identity)).data);
      if (detail.number !== pull.number || !samePull(detail, branch, sha)) throw changed();
      await heads(branch, sha); note('completed');
      return result;
    } catch { try { note('uncertain'); } catch { /* Never retry or compensate an uncertain PR creation. */ } throw uncertain(); }
  };
  return { repo, identity, root, fresh, heads, create };
}

export async function recoverAutoPr(adapter: GiteaAdapter, raw: unknown, access: Access, audit?: WebChangeAudit, config?: GitAppendConfig): Promise<AutoPrState> {
  const value = fields(raw, ['baseBranch', 'baseSha', 'draftSha', 'title', 'confirm']), parsed = baseline(value, false);
  if (typeof value.title !== 'string' || !value.title.trim() || value.title.length > 200 || /[\x00-\x1f\x7f]/.test(value.title) || Buffer.from(value.title).toString('utf8') !== value.title) throw invalid();
  const input: AutoPrRecoverRequest = { ...parsed, draftSha: parsed.draftSha!, title: value.title, confirm: true };
  const ctx = await lifecycle(adapter, input, access);
  const check = async () => {
    const state = await readAutoPr(adapter, ctx.fresh);
    await ctx.heads(state.branch, input.draftSha);
    if (state.state === 'open') throw changed();
    if (state.state !== 'orphaned' || state.pull || !state.draftSha) throw recoveryRequired();
    return state;
  };
  const state = await check();
  audit?.('auto-pr.recover.started', ctx.repo.id, ctx.identity.user.id, input.draftSha, state.branch);
  await check();
  return ctx.create(state.branch, input.draftSha, input.title, 'auto-pr.recover', audit, config);
}

export async function startAutoPrCycle(adapter: GiteaAdapter, raw: unknown, access: Access, audit?: WebChangeAudit, config?: GitAppendConfig): Promise<AutoPrResult> {
  const value = fields(raw, ['number', 'baseBranch', 'baseSha', 'draftSha', 'message', 'files', 'confirm']), parsed = baseline(value, true);
  if (typeof value.number !== 'number' || !Number.isSafeInteger(value.number) || value.number <= 0) throw invalid();
  const ctx = await lifecycle(adapter, parsed, access), state = await readAutoPr(adapter, ctx.fresh);
  const change = validateWebChange({ baseBranch: parsed.baseBranch, baseSha: parsed.baseSha, newBranch: state.branch, message: value.message, files: value.files });
  if (change.message.length > 200) throw invalid();
  const input: AutoPrCycleRequest = { ...parsed, number: value.number, message: change.message, files: change.files, confirm: true };
  const historical = (pull: PullRequest | null) => pull?.number === input.number && pull.state === 'closed' && pull.merged && pull.author.id === ctx.identity.user.id && pull.author.login === ctx.identity.user.login && pull.baseRepoId === ctx.repo.id && pull.headRepoId === ctx.repo.id && pull.base === input.baseBranch && pull.head === state.branch;
  const reviewedHead = async () => {
    // Gitea's historical PR head.sha follows the reused branch. Its native PR ref pins the reviewed commit.
    const ref = `refs/pull/${input.number}/head`;
    const { data } = await adapter.request<Array<{ ref: string; object: { type: string; sha: string } }>>(`${ctx.root}/git/refs/pull/${input.number}/head`, ctx.identity);
    if (!Array.isArray(data) || data.length !== 1 || data[0].ref !== ref || data[0].object?.type !== 'commit') throw changed();
    return validCommit(data[0].object.sha);
  };
  let originalHead: string | undefined;
  const check = async () => {
    const current = await readAutoPr(adapter, ctx.fresh);
    await ctx.heads(state.branch, input.draftSha);
    if (current.state === 'open' || current.pull?.number !== input.number) throw changed();
    if (!current.pull?.merged || current.state !== 'closed') throw recoveryRequired();
    if (!historical(current.pull)) throw changed();
    const detail = mapAutoPr((await adapter.request(`${ctx.root}/pulls/${input.number}`, ctx.identity)).data, state.branch);
    if (!historical(detail)) throw changed();
    const reviewed = await reviewedHead();
    if (originalHead !== undefined && reviewed !== originalHead || input.draftSha !== null && reviewed !== input.draftSha) throw changed();
    originalHead = reviewed;
    await ctx.fresh();
  };
  await check();
  if (!config) throw new PortalError(503, 'AUTO_PR_APPEND_UNAVAILABLE', '新周期需要启用并验证安全 Git 写入运行时。');
  const result = await appendGitChanges(adapter, { branch: state.branch, expectedSha: input.draftSha, baseBranch: input.baseBranch, baseSha: input.baseSha, message: input.message, files: input.files, cycle: true }, ctx.fresh, check, config, audit);
  try {
    const current = await readAutoPr(adapter, ctx.fresh);
    if (current.state !== 'closed' || !historical(current.pull) || await reviewedHead() !== originalHead) throw changed();
    await ctx.heads(state.branch, result.commitSha);
    audit?.('auto-pr.cycle.review-started', ctx.repo.id, ctx.identity.user.id, result.commitSha, JSON.stringify({ branch: state.branch, number: input.number }));
    const latest = await readAutoPr(adapter, ctx.fresh);
    if (latest.state !== 'closed' || !historical(latest.pull) || await reviewedHead() !== originalHead) throw changed();
    await ctx.heads(state.branch, result.commitSha);
    const created = await ctx.create(state.branch, result.commitSha, input.message, 'auto-pr.cycle', audit, config);
    return { change: result, pull: created.pull!, appendSupported: created.appendSupported };
  } catch (error) {
    if (error instanceof PortalError && error.code === 'AUTO_PR_OUTCOME_UNKNOWN') throw error;
    try { audit?.('auto-pr.cycle.uncertain', ctx.repo.id, ctx.identity.user.id, result.commitSha, state.branch); } catch { /* Preserve the already pushed commit. */ }
    throw uncertain();
  }
}
