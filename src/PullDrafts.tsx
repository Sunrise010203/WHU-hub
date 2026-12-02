import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { MeResponse, PageResult, PullRequest, Repository } from '../shared/contracts';
import type { DraftCreateContext, DraftCreateInput, DraftPreview, DraftTransition, NativeDraftState } from '../shared/native-pr-drafts';
import { API, ApiFailure, post, request } from './api';
import { WorkflowRecovery, useWorkflowWrite, type WorkflowTarget } from './workflow-write';
import './pull-workflow.css';

const capability = 'independent-pr-draft-v1';
const digest = /^[a-f0-9]{64}$/;
const sha = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/;
const id = (value: number) => Number.isSafeInteger(value) && value > 0;
const failureText = (error: unknown) => error instanceof Error ? error.message : '暂时无法读取草稿状态。';
const unavailable = (error: unknown) => error instanceof ApiFailure && ['NATIVE_PR_DRAFTS_DISABLED', 'NATIVE_PR_DRAFT_UNSUPPORTED'].includes(error.code || '');
type DraftReceipt = NativeDraftState & { nonAtomic: true };
type CreateFields = { baseBranch: string; headBranch: string; title: string; body: string };

function exactState(value: DraftReceipt, repoId: number, expected: {
  headRepoId: number; baseBranch: string; headBranch: string; baseSha: string; headSha: string; number?: number;
}) {
  const choice = value?.selection;
  if (value?.capability !== capability || value.nonAtomic !== true || !choice || !id(value.index) ||
      choice.base_repo_id !== repoId || choice.head_repo_id !== expected.headRepoId ||
      choice.base_branch !== expected.baseBranch || choice.head_branch !== expected.headBranch ||
      expected.number !== undefined && value.index !== expected.number || !id(choice.pull_request_id) || !id(value.issue_id) ||
      value.base_commit_id !== expected.baseSha || value.head_commit_id !== expected.headSha || typeof value.context_id !== 'string' || !digest.test(value.context_id) ||
      !Number.isSafeInteger(value.draft_revision) || value.draft_revision < 0 ||
      [value.draft, value.legacy_wip, value.merge_blocked, value.merge_intent_pending, value.is_closed, value.has_merged, value.can_transition]
        .some(flag => typeof flag !== 'boolean') || value.merge_blocked !== (value.draft || value.legacy_wip) ||
      value.can_transition && (value.is_closed || value.has_merged || value.merge_intent_pending)) throw Error('服务返回的草稿状态与当前 PR 或分支版本不一致。');
  return value;
}

function pullVersion(pr: PullRequest) {
  return { number: pr.number, headRepoId: pr.headRepoId, baseBranch: pr.base, headBranch: pr.head, baseSha: pr.baseSha, headSha: pr.headSha };
}

async function preview<T>(path: string, me: MeResponse, input: T) {
  const result = await post<DraftPreview>(API + path + '/preview', me.csrfToken, input);
  if (result?.capability !== capability || result.nonAtomic !== true || typeof result.revision !== 'string' || !digest.test(result.revision)) throw Error('服务未返回有效的草稿确认凭据。');
  return { input, revision: result.revision };
}

async function fingerprint(title: string, body: string) {
  const bytes = new TextEncoder().encode(JSON.stringify([title, body]));
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), byte => byte.toString(16).padStart(2, '0')).join('');
}

export function usePullDraftCreation(me: MeResponse, repo: Repository, fields: CreateFields) {
  const root = '/repos/' + repo.id, path = root + '/pull-drafts';
  const [selected, setSelected] = useState(false), [working, setWorking] = useState(false);
  const [checked, setChecked] = useState(false), [error, setError] = useState('');
  const [plan, setPlan] = useState<{ input: DraftCreateInput; revision: string }>();
  const [created, setCreated] = useState<number>(), [recovered, setRecovered] = useState<number>();
  const write = useWorkflowWrite(me, repo.id, 'pull-draft-create', '草稿创建');
  const current = plan?.input;
  const validPlan = !!current && current.baseBranch === fields.baseBranch && current.headBranch === fields.headBranch &&
    current.title === fields.title && current.body === fields.body;
  const enabled = me.mode === 'gitea' && me.collaborationFeatures?.nativePullDrafts !== false && !repo.archived && repo.permissions.write;
  const busy = working || write.busy;

  function reset() { setPlan(undefined); setChecked(false); setError(''); write.clearError(); }
  async function prepare() {
    if (!enabled || !selected || busy || write.pending) return;
    reset(); setWorking(true);
    try {
      const params = new URLSearchParams({ headRepoId: String(repo.id), baseBranch: fields.baseBranch, headBranch: fields.headBranch });
      const c = await request<DraftCreateContext & { nonAtomic: true }>(API + path + '/context?' + params, undefined, { cache: 'no-store' });
      if (c?.capability !== capability || c.nonAtomic !== true || c.headRepoId !== repo.id ||
          c.baseBranch !== fields.baseBranch || c.headBranch !== fields.headBranch || !sha.test(c.baseSha) ||
          !sha.test(c.headSha) || c.headSha.length !== c.baseSha.length) throw Error('服务返回的分支版本与选择不一致。');
      setPlan(await preview(path, me, { ...fields, headRepoId: c.headRepoId, baseSha: c.baseSha, headSha: c.headSha, draft: true as const }));
    } catch (reason) { setError(failureText(reason)); }
    finally { setWorking(false); }
  }

  async function submit() {
    if (!enabled || !selected || !plan || !validPlan || !checked || busy || write.pending) return;
    const { input, revision } = plan;
    setWorking(true);
    try {
      const reference = await fingerprint(input.title, input.body);
      const result = await write.run<DraftReceipt>(path, { input, expectedPreview: revision, confirm: true, nonAtomic: true },
        { operation: 'create', name: input.headBranch + ' → ' + input.baseBranch, reference,
          baseBranch: input.baseBranch, headBranch: input.headBranch, headRepoId: input.headRepoId, baseSha: input.baseSha, headSha: input.headSha },
        value => { const s = exactState(value, repo.id, input); return s.draft && s.draft_revision === 0 && !s.is_closed && !s.has_merged; });
      setPlan(undefined); setChecked(false);
      if (result) setCreated(result.index);
    } catch (reason) { setError(failureText(reason)); }
    finally { setWorking(false); }
  }

  async function recover(target: WorkflowTarget) {
    setRecovered(undefined);
    if (target.operation !== 'create' || target.headRepoId !== repo.id || !target.baseBranch || !target.headBranch ||
        !target.reference || !digest.test(target.reference) || !target.baseSha || !target.headSha) throw Error('缺少上次创建的原始凭据。');
    const matches: PullRequest[] = [];
    for (let page = 1; page <= 20; page++) {
      const result = await request<PageResult<PullRequest>>(API + root + '/pulls?state=all&page=' + page, undefined, { cache: 'no-store' });
      if (!Array.isArray(result?.items) || result.page !== page || typeof result.hasMore !== 'boolean') throw Error('服务未返回完整的 PR 列表。');
      for (const item of result.items) {
        if (item?.baseRepoId === repo.id && item.headRepoId === target.headRepoId && item.base === target.baseBranch &&
            item.head === target.headBranch && item.baseSha === target.baseSha && item.headSha === target.headSha &&
            item.author.id === me.user!.id && item.author.login === me.user!.login && id(item.number) &&
            await fingerprint(item.title, item.body) === target.reference) matches.push(item);
      }
      if (!result.hasMore) break;
      if (page === 20) throw Error('可核对列表超过 20 页。请保留标记，在协作空间核对原操作。');
    }
    if (matches.length !== 1) throw Error(matches.length ? '找到多条匹配记录，请在协作空间核对原操作。' :
      '当前未找到同标题、正文和提交的 PR。分支或 PR 可能已变化，请在协作空间核对并保留记录。');
    const candidate = matches[0];
    const state = exactState(await request<DraftReceipt>(API + root + '/pulls/' + candidate.number + '/draft-state', undefined, { cache: 'no-store' }), repo.id, pullVersion(candidate));
    setRecovered(candidate.number);
    return '找到匹配的 PR #' + candidate.number + '，当前状态为' + (state.draft ? '草稿。' : '正式 PR。');
  }

  return { enabled, selected: enabled && selected, busy, pending: write.pending, plan, validPlan, checked, setChecked, prepare, submit, reset, created, recovered,
    select(value: boolean) { reset(); setSelected(value); }, error: error || write.error, write, recover };
}

type Creation = ReturnType<typeof usePullDraftCreation>;
export function PullDraftPreview({ creation }: { creation: Creation }) {
  if (!creation.selected) return null;
  const input = creation.plan?.input;
  return <>
    {creation.error && <p className="inline-error" role="alert">{creation.error}</p>}
    {input && creation.validPlan && <div className="pull-draft-preview">
      <p><strong>草稿 PR</strong> · <bdi>{input.title}</bdi></p>
      <p><code>{input.headBranch} · {input.headSha.slice(0, 12)}</code> → <code>{input.baseBranch} · {input.baseSha.slice(0, 12)}</code></p>
      <label className="collab-checkbox"><input type="checkbox" checked={creation.checked} onChange={event => creation.setChecked(event.target.checked)} />
        我已核对分支和提交，同意创建草稿 PR
      </label>
      <button className="button primary" type="button" disabled={!creation.checked || creation.busy || !!creation.pending} onClick={() => void creation.submit()}>确认创建草稿 PR</button>
    </div>}
  </>;
}

export function PullDraftCreationResult({ repo, creation }: { repo: Repository; creation: Creation }) {
  if (!creation.enabled) return creation.pending ? <p className="collab-notice" role="alert">有草稿创建结果待核对，请在协作空间核对原操作。</p> : null;
  const number = creation.created || creation.recovered;
  return <>
    <WorkflowRecovery write={creation.write} read={creation.recover} noun="草稿创建" />
    {number && <p role="status" className="collab-notice"><Link to={'/repo/' + repo.id + '/pulls/' + number}>查看{creation.created ? '新建草稿' : '核对到的 PR'} #{number}</Link></p>}
  </>;
}

export function usePullDraftState(me: MeResponse, repo: Repository, pr: PullRequest) {
  const client = useQueryClient();
  const path = '/repos/' + repo.id + '/pulls/' + pr.number + '/draft-state';
  const read = (signal?: AbortSignal) => request<DraftReceipt>(API + path, signal, { cache: 'no-store' }).then(value => exactState(value, repo.id, pullVersion(pr)));
  const supported = me.collaborationFeatures?.nativePullDrafts !== false;
  const enabled = supported && me.mode === 'gitea' && pr.baseRepoId === repo.id && pr.state === 'open' && !pr.merged && !repo.archived;
  const write = useWorkflowWrite(me, repo.id, 'pull-draft-state-' + pr.number, '草稿状态修改');
  const key = ['pull-native-draft', me.user!.id, path, pr.headSha, pr.baseSha];
  const query = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => read(signal), enabled, retry: false, gcTime: 0, refetchOnWindowFocus: false,
  });
  const blocked = !!write.pending || write.busy || supported && !!query.data?.merge_blocked ||
    enabled && (query.isPending || !!query.error && !unavailable(query.error));
  return { path, read, enabled, write, query, blocked, update: (value: DraftReceipt) => client.setQueryData(key, value) };
}

export function PullDraftControl({ me, pr, draft }: { me: MeResponse; pr: PullRequest; draft: ReturnType<typeof usePullDraftState> }) {
  const { query, write } = draft;
  const [working, setWorking] = useState(false), [confirmed, setConfirmed] = useState(false), [status, setStatus] = useState(''), [error, setError] = useState('');
  const [plan, setPlan] = useState<{ input: DraftTransition; revision: string }>();
  const state = query.data;
  const valid = state && plan && plan.input.expected_context_id === state.context_id && plan.input.expected_revision === state.draft_revision && plan.input.expected_draft === state.draft;
  const editable = draft.enabled && !!state?.can_transition && !query.isFetching && !query.error && !write.pending;
  function clear() { setPlan(undefined); setConfirmed(false); }
  async function prepare() {
    if (!state || !editable || working || write.busy) return;
    setError(''); setStatus(''); write.clearError(); clear(); setWorking(true);
    try {
      const latest = await draft.read();
      if (latest.context_id !== state.context_id || latest.draft_revision !== state.draft_revision || latest.draft !== state.draft || !latest.can_transition) {
        query.refetch(); throw Error('草稿状态已变化，请重新选择操作。');
      }
      const input = { selection: latest.selection, expected_context_id: latest.context_id, expected_draft: latest.draft,
        expected_revision: latest.draft_revision, draft: !latest.draft, head_commit_id: latest.head_commit_id, base_commit_id: latest.base_commit_id };
      setPlan(await preview(draft.path, me, input));
    } catch (reason) { setError(failureText(reason)); }
    finally { setWorking(false); }
  }
  async function submit() {
    if (!plan || !valid || !confirmed || !editable || write.busy || working) return;
    const { input, revision } = plan;
    const result = await write.run<DraftReceipt>(draft.path, { input, expectedPreview: revision, confirm: true, nonAtomic: true },
      { operation: input.draft ? 'draft' : 'ready', number: pr.number, draftPullId: input.selection.pull_request_id,
        name: 'PR #' + pr.number, headSha: pr.headSha, baseSha: pr.baseSha },
      value => {
        const current = exactState(value, pr.baseRepoId, pullVersion(pr));
        return current.selection.pull_request_id === input.selection.pull_request_id && current.context_id === input.expected_context_id &&
          current.draft === input.draft && current.draft_revision === input.expected_revision + 1;
      });
    clear();
    if (result) {
      draft.update(result);
      setStatus(result.draft ? '已转为草稿。' : '已转为正式 PR。');
      await query.refetch();
    }
  }
  async function recover(target: WorkflowTarget) {
    if (target.number !== pr.number || !target.draftPullId || target.baseSha !== pr.baseSha || target.headSha !== pr.headSha) {
      throw Error('原 PR 的提交已变化，请保留记录，在协作空间核对。');
    }
    const current = await draft.read();
    if (current.selection.pull_request_id !== target.draftPullId) throw Error('无法确认这是原 PR。');
    return current.draft ? '原 PR 当前为草稿。' : '原 PR 当前为正式 PR。';
  }
  if (me.collaborationFeatures?.nativePullDrafts === false) return write.pending ? <p className="collab-notice" role="alert">有草稿状态修改待核对，请在协作空间核对原操作。</p> : null;
  if (!draft.enabled && !write.pending) return null;
  if (unavailable(query.error) && !write.pending) return null;
  return <section className="collab-section pull-draft-control">
    {draft.enabled && <>
      <h3>草稿状态 {state && <span className="collab-state">{state.draft ? '草稿 PR' : '正式 PR'}</span>}</h3>
      {query.isPending && <p className="muted" role="status">正在核对草稿状态…</p>}
      {query.error && <p className="inline-error" role="alert">{failureText(query.error)} <button type="button" className="text-link" onClick={() => void query.refetch()}>重试</button></p>}
      {state?.legacy_wip && <p className="muted">当前标题带有旧版 WIP 标记，取消草稿后仍需处理此标记才可合并。</p>}
      {editable && !plan && <button type="button" className="button secondary small" disabled={working || write.busy} onClick={() => void prepare()}>
        {state?.draft ? '准备送审' : '转为草稿'}
      </button>}
      {plan && valid && <div className="pull-draft-preview">
        <p>当前提交 <code>{pr.headSha.slice(0, 12)}</code> 将{plan.input.draft ? '撤回为草稿。' : '转为正式 PR，供团队审核。'}</p>
        <label className="workflow-confirm"><input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} />我已核对当前提交和目标状态</label>
        <div className="collab-actions"><button type="button" className="button primary" disabled={!confirmed || !editable || write.busy} onClick={() => void submit()}>确认修改草稿状态</button>
          <button type="button" className="button secondary" disabled={write.busy} onClick={clear}>取消</button></div>
      </div>}
      {plan && !valid && <button type="button" className="button secondary small" onClick={clear}>清除过期核对</button>}
      {(error || write.error) && <p className="inline-error" role="alert">{error || write.error}</p>}
      {status && <p role="status">{status}</p>}
    </>}
    <WorkflowRecovery write={write} read={recover} after={() => void query.refetch()} noun="草稿状态修改" />
  </section>;
}
