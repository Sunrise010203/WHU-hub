import { createHash } from 'node:crypto';
import type { Repository } from '../shared/contracts';
import type { DraftCreateContext, DraftCreateInput, DraftPreview, DraftTransition, NativeDraftState } from '../shared/native-pr-drafts';
import { PortalError, type Identity } from './domain';
import { forkReadAuthority } from './fork-read-authority';
import type { GiteaAdapter } from './gitea';
import { bad, branch, capability, changed, createInput, digest, fields, invalid, object, positive, sha, stateDTO, transitionInput, type DraftRepository } from './native-pr-draft-contract';

type Access = (id: number) => Promise<{ identity: Identity; repo: Repository }>;
export type NativeDraftAudit = (event: string, repo: number, actor: number, head: string, detail: string) => void;
export type DraftOperation = { kind: 'create' } | { kind: 'transition'; number: number };
const hash = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex');
const same = (a: unknown, b: unknown) => hash(a) === hash(b);
const unsupported = () => new PortalError(422, 'NATIVE_PR_DRAFT_UNSUPPORTED', '此操作需要独立持久化的原生草稿能力，不会降级为标题或创建后转换。');
const unknown = () => new PortalError(503, 'NATIVE_PR_DRAFT_OUTCOME_UNKNOWN', '结果待核对，可能已经提交；请只读检查原生PR草稿状态，不要重发或补偿删除。');
const rootOf = (r: Repository) => `/api/v1/repos/${encodeURIComponent(r.owner)}/${encodeURIComponent(r.name)}`;

async function open(adapter: GiteaAdapter, id: number, access: Access) {
  if (!positive(id)) throw invalid();
  const authority = await forkReadAuthority(adapter, id, access, { bad, stale: changed }), identity = authority.identity, target = authority.initial.repo;
  const root = rootOf(target);
  const get = async (path: string) => {
    await authority.fresh(); const r = await adapter.request<unknown>(path, identity); await authority.fresh(); if (r.status !== 200) throw bad(); return r.data;
  };
  const capabilities = async () => {
    let raw: unknown;
    try { raw = await get(root + '/pulls/draft-capabilities'); } catch (e) { if (e instanceof PortalError && e.status === 404) throw unsupported(); throw e; }
    let v: Record<string, any>; try { v = object(raw); } catch { throw bad(); }
    if (v.capability !== capability || typeof v.atomic_create !== 'boolean' || typeof v.versioned_transition !== 'boolean') throw unsupported();
    return { capability, atomic_create: v.atomic_create, versioned_transition: v.versioned_transition };
  };
  const caps = await capabilities();
  const checkCaps = async () => { if (!same(caps, await capabilities())) throw changed(); };
  const network = async (sourceId: number) => {
    const repos = new Map<number, Repository>();
    const walk = async (start: number) => {
      const seen = new Set<number>(); let current = start;
      for (let depth = 0; depth < 64; depth++) {
        if (!positive(current) || seen.has(current)) throw bad(); seen.add(current);
        const r = await authority.read(current); repos.set(current, r);
        if (!r.fork) { if (r.parentId !== undefined && r.parentId !== 0) throw bad(); return r.id; }
        if (!positive(r.parentId)) throw bad(); current = r.parentId;
      }
      throw unsupported();
    };
    const baseRoot = await walk(id), headRoot = await walk(sourceId); if (baseRoot !== headRoot) throw unsupported();
    await authority.fresh();
    const repositories: DraftRepository[] = [...repos.values()].sort((a, b) => a.id - b.id).map(r => ({ id: r.id, owner_id: r.ownerId!, owner_name: r.owner, name: r.name, created_unix: Math.floor(Date.parse(r.createdAt!) / 1000), is_fork: r.fork!, fork_id: r.parentId || 0, is_private: r.visibility === 'private', is_archived: r.archived! }));
    return { repositories, source: repos.get(sourceId)! };
  };
  const head = async (repo: Repository, name: string) => {
    try { const r = object(await get(rootOf(repo) + '/branches/' + encodeURIComponent(name))); if (r.name !== name) throw bad(); return sha(r.commit?.id); }
    catch (e) { if (e instanceof PortalError && e.status === 400) throw bad(); throw e; }
  };
  const checkedState = async (raw: unknown, number: number) => {
    const v = stateDTO(raw), s = v.state;
    if (s.index !== number || s.selection.base_repo_id !== id) throw bad();
    const net = await network(s.selection.head_repo_id); if (!same(v.repositories, net.repositories)) throw bad();
    const base = await head(target, s.selection.base_branch), source = await head(net.source, s.selection.head_branch);
    if (s.base_commit_id !== base || s.head_commit_id !== source) throw changed();
    await checkCaps(); await authority.fresh(); return s;
  };
  const readState = async (number: number) => {
    if (!positive(number)) throw invalid(); return checkedState(await get(root + `/pulls/${number}/draft-state`), number);
  };
  const readCreation = async (v: { headRepoId: number; baseBranch: string; headBranch: string }): Promise<DraftCreateContext> => {
    if (!caps.atomic_create) throw unsupported();
    const net = await network(v.headRepoId);
    if (net.repositories.some(r => r.is_archived) || target.empty || net.source.empty || target.pullsEnabled === false || id === v.headRepoId && v.baseBranch === v.headBranch) throw unsupported();
    const baseSha = await head(target, v.baseBranch), headSha = await head(net.source, v.headBranch); if (baseSha.length !== headSha.length) throw bad();
    await checkCaps(); await authority.fresh(); return { capability, headRepoId: v.headRepoId, baseBranch: v.baseBranch, headBranch: v.headBranch, baseSha, headSha };
  };
  return { authority, identity, target, root, caps, checkedState, readState, readCreation, checkCaps };
}
type Context = Awaited<ReturnType<typeof open>>;

export async function readNativeDraft(adapter: GiteaAdapter, id: number, number: number, access: Access) {
  const c = await open(adapter, id, access), state = await c.readState(number);
  if (!same(state, await c.readState(number))) throw changed(); return { ...state, nonAtomic: true as const };
}
export async function readNativeDraftCreation(adapter: GiteaAdapter, id: number, raw: unknown, access: Access) {
  const v = fields(raw, ['headRepoId', 'baseBranch', 'headBranch']);
  if (typeof v.headRepoId !== 'string' || !/^[1-9]\d*$/.test(v.headRepoId) || !positive(Number(v.headRepoId))) throw invalid();
  const input = { headRepoId: Number(v.headRepoId), baseBranch: branch(v.baseBranch), headBranch: branch(v.headBranch) }, c = await open(adapter, id, access), context = await c.readCreation(input);
  if (!same(context, await c.readCreation(input))) throw changed(); return { ...context, nonAtomic: true as const };
}
function inputFor(op: DraftOperation, raw: unknown) { return op.kind === 'create' ? createInput(raw) : transitionInput(raw); }
async function prepare(c: Context, op: DraftOperation, input: DraftCreateInput | DraftTransition) {
  let proof: DraftCreateContext | NativeDraftState;
  if (op.kind === 'create') {
    const v = input as DraftCreateInput; proof = await c.readCreation(v);
    if (proof.baseSha !== v.baseSha || proof.headSha !== v.headSha || !same(proof, await c.readCreation(v))) throw changed();
  } else {
    if (!c.caps.versioned_transition) throw unsupported();
    const v = input as DraftTransition, s = await c.readState(op.number); proof = s;
    if (!s.can_transition || s.is_closed || s.has_merged || s.merge_intent_pending) throw unsupported();
    if (!same(s.selection, v.selection) || s.context_id !== v.expected_context_id || s.draft !== v.expected_draft || s.draft_revision !== v.expected_revision || s.head_commit_id !== v.head_commit_id || s.base_commit_id !== v.base_commit_id || !same(s, await c.readState(op.number))) throw changed();
  }
  return { proof, revision: hash(['native-pr-draft-portal-v1', op, input, proof, c.caps, c.authority.binding()]) };
}
export async function previewNativeDraft(adapter: GiteaAdapter, id: number, op: DraftOperation, raw: unknown, access: Access): Promise<DraftPreview> {
  const input = inputFor(op, raw), c = await open(adapter, id, access), p = await prepare(c, op, input);
  return { capability, revision: p.revision, nonAtomic: true };
}
export async function submitNativeDraft(adapter: GiteaAdapter, id: number, op: DraftOperation, raw: unknown, access: Access, audit: NativeDraftAudit = () => {}) {
  const v = fields(raw, ['input', 'expectedPreview', 'confirm', 'nonAtomic']); digest(v.expectedPreview);
  if (v.confirm !== true || v.nonAtomic !== true) throw invalid();
  const input = inputFor(op, v.input), c = await open(adapter, id, access), p = await prepare(c, op, input);
  if (p.revision !== v.expectedPreview) throw changed();
  const heads = op.kind === 'create' ? { head: (input as DraftCreateInput).headSha, base: (input as DraftCreateInput).baseSha } : { head: (input as DraftTransition).head_commit_id, base: (input as DraftTransition).base_commit_id };
  const detail = JSON.stringify({ operation: op, preview: p.revision, ...(op.kind === 'transition' ? { selection: (input as DraftTransition).selection, expectedRevision: (input as DraftTransition).expected_revision } : { headRepoId: (input as DraftCreateInput).headRepoId }), draft: input.draft, base: heads.base });
  audit('native-pr-draft.started', id, c.identity.user.id, heads.head, detail);
  if ((await prepare(c, op, input)).revision !== p.revision) throw changed();
  await c.authority.fresh(); c.authority.check();
  let path: string, payload: unknown;
  if (op.kind === 'transition') { path = c.root + `/pulls/${op.number}/draft-state`; payload = input; }
  else {
    const v = input as DraftCreateInput, source = await c.authority.read(v.headRepoId);
    path = c.root + '/pulls/drafts';
    payload = { title: v.title, body: v.body, base: v.baseBranch, head: v.headRepoId === id ? v.headBranch : `${source.owner}/${source.name}:${v.headBranch}`, draft: true, allow_maintainer_edit: false, draft_context: { head_repo_id: v.headRepoId, base_repo_id: id, head_commit_id: v.headSha, base_commit_id: v.baseSha } };
  }
  c.authority.check();
  // From this point even a native refusal may follow committed work. Never replay or compensate.
  try {
    const r = await adapter.request<unknown>(path, c.identity, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
    if (r.status !== (op.kind === 'create' ? 201 : 200)) throw bad();
    let state: NativeDraftState;
    if (op.kind === 'transition') {
      const v = input as DraftTransition, expected = { ...p.proof as NativeDraftState, draft: v.draft, draft_revision: v.expected_revision + 1, merge_blocked: v.draft || (p.proof as NativeDraftState).legacy_wip };
      state = await c.checkedState(r.data, op.number);
      if (!same(state, expected) || !same(state, await c.readState(op.number))) throw bad();
    } else {
      const v = input as DraftCreateInput, pr = object(r.data);
      if (!positive(pr.id) || !positive(pr.number) || pr.draft !== true || pr.title !== v.title || pr.body !== v.body || pr.state !== 'open' || pr.merged !== false || pr.user?.id !== c.identity.user.id || pr.user?.login !== c.identity.user.login || pr.base?.ref !== v.baseBranch || pr.head?.ref !== v.headBranch || pr.base?.sha !== v.baseSha || pr.head?.sha !== v.headSha || pr.base?.repo?.id !== id || pr.head?.repo?.id !== v.headRepoId) throw bad();
      state = await c.readState(pr.number);
      if (state.selection.pull_request_id !== pr.id || state.selection.head_repo_id !== v.headRepoId || state.selection.base_branch !== v.baseBranch || state.selection.head_branch !== v.headBranch || !state.draft || state.draft_revision !== 0 || state.is_closed || state.has_merged || state.merge_intent_pending || !state.can_transition || state.head_commit_id !== v.headSha || state.base_commit_id !== v.baseSha) throw bad();
      if (!same(p.proof, await c.readCreation(v))) throw changed();
    }
    const verify = async () => { if (!same(state, await c.readState(state.index))) throw changed(); await c.checkCaps(); await c.authority.fresh(); c.authority.check(); };
    await verify(); audit('native-pr-draft.completed', id, c.identity.user.id, heads.head, detail); await verify();
    return { ...state, nonAtomic: true as const };
  } catch {
    try { audit('native-pr-draft.uncertain', id, c.identity.user.id, heads.head, detail); } catch { /* Audit failure cannot authorize replay. */ }
    throw unknown();
  }
}
