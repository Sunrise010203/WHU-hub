import type { PageResult, RefKind, Repository, RepositoryRef, RefCreateRequest, RefCreateResult } from '../shared/contracts';
import { DemoAdapter } from './demo';
import { GiteaAdapter } from './gitea';
import { missing, PortalError, validCommit, validRef, type Identity } from './domain';

type Access = () => Promise<{ identity: Identity; repo: Repository }>;
type Adapter = GiteaAdapter | DemoAdapter;
export type RefAudit = (event: string, repo: number, user: number, sha: string, detail: string) => void;
const invalid = () => new PortalError(400, 'INVALID_REF_REQUEST', '版本类型、参数或名称无效。');
const unsupported = () => new PortalError(422, 'UNSUPPORTED_REF', '仓库或版本对象超出当前支持范围，请使用原生代码服务。');
const badResponse = () => new PortalError(502, 'INVALID_REF_RESPONSE', '代码服务返回了无效的版本信息。');
const object = (value: unknown, keys: string[]): Record<string, unknown> => {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(key => !keys.includes(key))) throw invalid();
  return value as Record<string, unknown>;
};
const kindOf = (value: unknown): RefKind => { if (value !== 'branch' && value !== 'tag') throw invalid(); return value; };
function readName(value: unknown): string {
  try { const name = validRef(value); if (Buffer.from(name).toString('utf8') !== name) throw invalid(); return name; } catch { throw invalid(); }
}
export function newName(value: unknown): string {
  const name = readName(value);
  if (name !== name.normalize('NFC') || /[<>"|]/.test(name) || /^(?:HEAD|@)$/i.test(name) || /^[a-f0-9]{40}$/i.test(name) || name.startsWith('refs/') || name.split('/').some(part => !part || part.startsWith('.') || part.endsWith('.') || /\.lock$/i.test(part) || /^git~\d+$/i.test(part) || /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part))) throw invalid();
  return name;
}
export function refWriteEnabled(env: NodeJS.ProcessEnv): boolean {
  if (env.WEB_REFS_ENABLED && !['true', 'false'].includes(env.WEB_REFS_ENABLED)) throw new Error('WEB_REFS_ENABLED must be true or false');
  return env.WEB_REFS_ENABLED === 'true';
}
export function validateRefCreate(raw: unknown): RefCreateRequest {
  const data = object(raw, ['kind', 'name', 'baseBranch', 'baseSha', 'message', 'commitSha', 'commitPage']), kind = kindOf(data.kind), name = newName(data.name), baseBranch = newName(data.baseBranch);
  let baseSha: string; try { baseSha = validCommit(data.baseSha); } catch { throw invalid(); }
  if (kind === 'branch') {
    if (['message', 'commitSha', 'commitPage'].some(key => Object.hasOwn(data, key)) || name.toLowerCase() === baseBranch.toLowerCase()) throw invalid();
    return { kind, name, baseBranch, baseSha };
  }
  if (Object.hasOwn(data, 'message') && (typeof data.message !== 'string' || data.message.length > 2000 || Buffer.from(data.message).toString('utf8') !== data.message || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(data.message) || data.message !== '' && !data.message.trim())) throw invalid();
  const base = { kind, name, baseBranch, baseSha, ...(data.message === undefined ? {} : { message: data.message as string }) };
  if (!Object.hasOwn(data, 'commitSha') && !Object.hasOwn(data, 'commitPage')) return base;
  const { commitPage } = data;
  if (typeof commitPage !== 'number' || !Number.isInteger(commitPage) || commitPage < 1 || commitPage > 10000) throw invalid();
  let commitSha: string; try { commitSha = validCommit(data.commitSha); } catch { throw invalid(); }
  return { ...base, commitSha, commitPage };
}
const nativeSha = (value: unknown): string => { try { return validCommit(value); } catch { throw unsupported(); } };
function nativeRef(kind: RefKind, raw: unknown): RepositoryRef {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw badResponse();
  const data = raw as { name: string; id?: string; commit?: { id?: string; sha?: string } };
  let name: string; try { name = readName(data.name); } catch { throw unsupported(); }
  const commitSha = nativeSha(kind === 'branch' ? data.commit?.id : data.commit?.sha);
  return { kind, name, commitSha, objectSha: kind === 'branch' ? commitSha : nativeSha(data.id) };
}

async function context(adapter: Adapter, access: Access, write = false) {
  const initial = await access(), { identity, repo } = initial;
  const id = repo.id, owner = repo.owner, name = repo.name, user = identity.user.id;
  const check = (current: typeof initial) => {
    if (!current.repo.permissions.read) throw missing();
    if (current.repo.id !== id || current.repo.owner !== owner || current.repo.name !== name || current.identity.user.id !== user) throw new PortalError(409, 'REF_CONFLICT', '项目或身份已变化，请刷新并核对。');
    if (write && !current.repo.permissions.write) throw new PortalError(403, 'INSUFFICIENT_PERMISSION', '此操作需要项目写入权限。');
    if (write && current.repo.empty) throw unsupported();
  };
  check(initial);
  const fresh = async () => check(await access());
  const root = `/api/v1/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`;
  const send = async <T>(suffix: string, method = 'GET', data?: unknown): Promise<T> => {
    if (!(adapter instanceof GiteaAdapter)) throw unsupported();
    return (await adapter.request<T>(root + suffix, identity, { method, ...(data === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) }) })).data;
  };
  const gitObject = async <T>(suffix: string): Promise<T> => {
    try { return await send<T>(suffix); } catch (error) { if (error instanceof PortalError && [404, 422].includes(error.status)) throw unsupported(); throw error; }
  };
  const verifyCommit = async (sha: string) => {
    const commit = await gitObject<{ sha: string }>(`/git/commits/${sha}?stat=false&verification=false&files=false`);
    if (commit?.sha !== sha) throw unsupported();
  };
  const exact = async (kind: RefKind, name: string): Promise<RepositoryRef> => {
    if (repo.empty) throw missing();
    if (adapter instanceof DemoAdapter) {
      const heads = kind === 'branch' ? await adapter.branchHeads(identity, id) : {};
      const sha = Object.hasOwn(heads, name) ? heads[name] : undefined;
      if (!sha) throw missing();
      return { kind, name, commitSha: nativeSha(sha), objectSha: nativeSha(sha) };
    }
    const result = nativeRef(kind, await send(`/${kind === 'branch' ? 'branches' : 'tags'}/${encodeURIComponent(name)}`));
    if (result.name !== name) throw unsupported();
    if (kind === 'tag' && result.objectSha !== result.commitSha) {
      let sha = result.objectSha; const seen = new Set<string>(); let found = false;
      for (let depth = 0; depth < 4; depth++) {
        if (seen.has(sha)) throw unsupported(); seen.add(sha);
        const tag = await gitObject<{ sha: string; object: { type: string; sha: string } }>(`/git/tags/${sha}`);
        if (tag?.sha !== sha) throw unsupported();
        const target = nativeSha(tag.object?.sha);
        if (tag.object.type === 'commit') { if (target !== result.commitSha) throw unsupported(); found = true; break; }
        if (tag.object.type !== 'tag') throw unsupported(); sha = target;
      }
      if (!found) throw unsupported();
    }
    await verifyCommit(result.commitSha); return result;
  };
  return { repo, identity, id, user, fresh, send, exact, verifyCommit };
}

export async function listRefs(adapter: Adapter, raw: unknown, access: Access): Promise<PageResult<RepositoryRef>> {
  const query = object(raw, ['kind', 'page']), kind = kindOf(query.kind), pageValue = query.page === undefined ? '1' : query.page;
  if (typeof pageValue !== 'string' || !/^[1-9]\d*$/.test(pageValue) || Number(pageValue) > 10000) throw invalid();
  const page = Number(pageValue), ctx = await context(adapter, access);
  let items: RepositoryRef[] = [];
  if (!ctx.repo.empty) {
    if (adapter instanceof DemoAdapter) {
      const all = kind === 'branch' ? Object.entries(await adapter.branchHeads(ctx.identity, ctx.id)) : [];
      items = all.slice((page - 1) * 20, page * 20).map(([name, sha]) => ({ kind, name, commitSha: nativeSha(sha), objectSha: nativeSha(sha) }));
    } else {
      const data = await ctx.send<unknown>(`/${kind === 'branch' ? 'branches' : 'tags'}?page=${page}&limit=20`);
      if (!Array.isArray(data) || data.length > 20) throw badResponse();
      items = data.map(item => nativeRef(kind, item));
      if (new Set(items.map(item => item.name)).size !== items.length) throw badResponse();
      await Promise.all([...new Set(items.map(item => item.commitSha))].map(sha => ctx.verifyCommit(sha)));
    }
  }
  await ctx.fresh(); return { items, page, hasMore: items.length === 20 };
}

export async function resolveRef(adapter: Adapter, raw: unknown, access: Access): Promise<RepositoryRef> {
  const query = object(raw, ['kind', 'name']), kind = kindOf(query.kind), name = readName(query.name), ctx = await context(adapter, access);
  const result = await ctx.exact(kind, name); await ctx.fresh(); return result;
}

export async function createRef(adapter: GiteaAdapter, raw: unknown, access: Access, audit?: RefAudit): Promise<RefCreateResult> {
  const input = validateRefCreate(raw), ctx = await context(adapter, access, true);
  const checkBase = async () => {
    if ((await ctx.exact('branch', input.baseBranch)).commitSha !== input.baseSha) throw new PortalError(409, 'STALE_BASE', '基线版本已变化，请刷新并重新确认。');
  };
  await checkBase();
  const target = input.kind === 'tag' ? input.commitSha ?? input.baseSha : input.baseSha;
  if (input.kind === 'tag' && input.commitPage !== undefined) {
    const query = new URLSearchParams({ sha: input.baseSha, page: String(input.commitPage), limit: '20', stat: 'false', verification: 'false', files: 'false' });
    const history = await ctx.send<Array<{ sha: string }>>(`/commits?${query}`);
    if (!Array.isArray(history) || history.length > 20) throw badResponse();
    const shas = history.map(item => nativeSha(item?.sha));
    if (new Set(shas).size !== shas.length) throw badResponse();
    if (!shas.includes(target)) throw new PortalError(409, 'REF_COMMIT_NOT_IN_HISTORY', '未在已核对的分支历史页找到此提交，请重新选择。');
    await ctx.verifyCommit(target);
    await checkBase();
  }
  try { await ctx.exact(input.kind, input.name); throw new PortalError(409, 'REF_EXISTS', '该类型的版本名称已存在，请先核对。'); }
  catch (error) { if (!(error instanceof PortalError && error.status === 404)) throw error; }
  await ctx.fresh();
  const note = (event: string) => audit?.(event, ctx.id, ctx.user, target, `${input.kind}:${input.name}`);
  const unknown = () => { try { note('ref.create.uncertain'); } catch { /* An uncertain write cannot become successful because audit also failed. */ } return new PortalError(503, 'WRITE_OUTCOME_UNKNOWN', '版本创建结果待核对，请检查同一目标，不要自动重试、更名重发或清理。'); };
  note('ref.create.started');
  let rawResult: unknown;
  try {
    rawResult = await ctx.send(input.kind === 'branch' ? '/branches' : '/tags', 'POST', input.kind === 'branch'
      ? { new_branch_name: input.name, old_ref_name: input.baseSha }
      : { tag_name: input.name, target, ...(input.message ? { message: input.message } : {}) });
  } catch (error) {
    if (error instanceof PortalError && error.status === 409) throw new PortalError(409, 'REF_CONFLICT', '版本创建冲突，请核对已有目标，不要覆盖。');
    throw unknown();
  }
  try {
    const returned = nativeRef(input.kind, rawResult), current = await ctx.exact(input.kind, input.name);
    if (returned.name !== input.name || returned.commitSha !== target || current.commitSha !== target || returned.objectSha !== current.objectSha ||
      (input.kind === 'branch' || !input.message ? current.objectSha !== target : current.objectSha === target)) throw unsupported();
    const latest = nativeRef(input.kind, await ctx.send(`/${input.kind === 'branch' ? 'branches' : 'tags'}/${encodeURIComponent(input.name)}`));
    if (latest.name !== current.name || latest.commitSha !== current.commitSha || latest.objectSha !== current.objectSha) throw unsupported();
    await ctx.fresh(); note('ref.create.created'); return { ...current, baseSha: input.baseSha };
  } catch { throw unknown(); }
}
