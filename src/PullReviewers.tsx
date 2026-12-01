import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { MeResponse, PullRequest, Repository, User } from '../shared/contracts';
import type { ReviewerContext, ReviewerRequests, ReviewerCandidates } from '../shared/pr-reviewer-requests';
import type { ReviewerTeam, ReviewerManagementSnapshot, ReviewerManagementCandidates } from '../shared/reviewer-management';
import { API, ApiFailure, request } from './api';
import { CompactSelect } from './CompactSelect';
import { WorkflowRecovery, useWorkflowWrite, type WorkflowTarget } from './workflow-write';

type Reviewer = { id: number; key: string; kind: 'user' | 'team'; label: string };
type Change = { action: 'add' | 'remove'; reviewer: Reviewer; revision: string };
type Selection = { headRepoId: number; base: string; head: string };
const digest = /^[a-f0-9]{64}$/;
const username = /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,99}$/;
const idValid = (id: number) => Number.isSafeInteger(id) && id > 0;
const same = (a: Reviewer, b: Reviewer) => a.kind === b.kind && a.id === b.id && a.key === b.key;
const selectPull = (pr: PullRequest): Selection => ({ headRepoId: pr.headRepoId, base: pr.baseSha, head: pr.headSha });
const errorText = (error: unknown) => error instanceof Error ? error.message : '暂时无法读取审核人。';

function validateContext(pr: PullRequest, value: ReviewerContext) {
  if (!value || value.number !== pr.number || value.baseRepoId !== pr.baseRepoId || value.headRepoId !== pr.headRepoId ||
      value.baseBranch !== pr.base || value.headBranch !== pr.head || value.baseSha !== pr.baseSha || value.headSha !== pr.headSha) {
    throw Error('审核人列表与当前 PR 版本不一致，请刷新 PR 后再试。');
  }
}

function reviewers(users: User[], teams: ReviewerTeam[], repo: Repository, limit: number): Reviewer[] {
  if (!Array.isArray(users) || users.length > limit || !Array.isArray(teams) || teams.length > 100 ||
      users.some(user => !user || !idValid(user.id) || typeof user.login !== 'string' || !username.test(user.login) || typeof user.name !== 'string') ||
      teams.some(team => !team || !idValid(team.id) || typeof team.name !== 'string' || !team.name || team.name.length > 100 ||
        team.organization?.id !== repo.ownerId || team.organization?.login !== repo.owner)) throw Error('服务未返回完整的审核人资料。');
  const rows: Reviewer[] = [
    ...users.map(user => ({ id: user.id, key: user.login, kind: 'user' as const, label: user.name + ' · @' + user.login })),
    ...teams.map(team => ({ id: team.id, key: team.name, kind: 'team' as const, label: team.organization.login + ' / ' + team.name })),
  ];
  if (new Set(rows.map(r => r.kind + ':' + r.id)).size !== rows.length ||
      new Set(rows.map(r => r.kind + ':' + r.key.toLowerCase())).size !== rows.length) throw Error('审核人名单含有重复身份。');
  return rows;
}

export default function PullReviewers({ me, repo, pr }: { me: MeResponse; repo: Repository; pr: PullRequest }) {
  const [open, setOpen] = useState(false), [selecting, setSelecting] = useState(false), [page, setPage] = useState(1);
  const [change, setChange] = useState<Change>(), [confirmed, setConfirmed] = useState(false), [note, setNote] = useState('');
  const organization = repo.ownerType === 'organization';
  const path = '/repos/' + repo.id + '/pulls/' + pr.number + (organization ? '/reviewer-management' : '/reviewer-requests');
  const selection = selectPull(pr), qs = new URLSearchParams({ ...selection, headRepoId: String(selection.headRepoId) });
  const active = me.mode === 'gitea' && !repo.archived && !pr.merged && pr.state === 'open' && repo.id === pr.baseRepoId;
  const writable = active && repo.permissions.write;
  const write = useWorkflowWrite(me, repo.id, 'pull-reviewers-' + pr.number, '审核人修改');
  const [readonly, setReadonly] = useState(false);

  function snapshot(value: ReviewerManagementSnapshot | ReviewerRequests) {
    validateContext(pr, value?.context);
    if (typeof value.revision !== 'string' || !digest.test(value.revision)) throw Error('审核人名单缺少版本凭据。');
    if (organization) {
      if (!('users' in value) || value.nonAtomic !== true) throw Error('缺少组织审核人名单。');
      return { revision: value.revision, rows: reviewers(value.users, value.teams, repo, 100) };
    }
    if (!('items' in value)) throw Error('缺少个人审核人名单。');
    return { revision: value.revision, rows: reviewers(value.items, [], repo, 100) };
  }

  const read = (signal?: AbortSignal) => request<ReviewerManagementSnapshot | ReviewerRequests>(API + path + '?' + qs, signal, { cache: 'no-store' }).then(snapshot);
  const list = useQuery({
    queryKey: ['pr-reviewers', me.user!.id, path, qs.toString()], queryFn: ({ signal }) => read(signal),
    enabled: active && open, retry: false, gcTime: 0, refetchOnWindowFocus: false,
  });
  const candidates = useQuery({
    queryKey: ['pr-reviewer-candidates', me.user!.id, path, qs.toString(), list.data?.revision, page],
    enabled: open && writable && selecting && !readonly && list.isSuccess && !write.pending, retry: false, gcTime: 0, refetchOnWindowFocus: false,
    queryFn: async ({ signal }) => {
      const params = new URLSearchParams(qs);
      if (!organization) params.set('page', String(page));
      const data = await request<ReviewerManagementCandidates | ReviewerCandidates>(API + path + '/candidates?' + params, signal, { cache: 'no-store' });
      validateContext(pr, data?.context);
      if (organization) {
        if (!('users' in data) || data.complete !== true || data.nonAtomic !== true) throw Error('缺少完整的组织审核人候选名单。');
        return { rows: reviewers(data.users, data.teams, repo, 1000), more: false };
      }
      if (!('items' in data) || data.page !== page || typeof data.hasMore !== 'boolean') throw Error('审核人候选名单与当前页不一致。');
      return { rows: reviewers(data.items, [], repo, 50), more: data.hasMore && page < 20 };
    },
  });
  function clear() { setChange(undefined); setConfirmed(false); }
  function choose(action: Change['action'], reviewer: Reviewer) {
    if (!list.data || list.isFetching || write.busy || write.pending) return;
    setNote(''); write.clearError(); setConfirmed(false);
    setChange({ action, reviewer, revision: list.data.revision });
  }
  async function submit() {
    if (!change || !confirmed || !writable || readonly || list.isFetching || list.error || list.data?.revision !== change.revision || write.pending) return;
    const { action, reviewer, revision } = change;
    const core = { ...selection, action, expectedRevision: revision, confirm: true, nonAtomic: true };
    const body = organization ? { ...core, kind: reviewer.kind, targetId: reviewer.id, targetName: reviewer.key } :
      { ...core, login: reviewer.key, reviewerId: reviewer.id };
    const result = await write.run<ReviewerManagementSnapshot | ReviewerRequests>(path, body,
      { operation: action, number: pr.number, name: reviewer.key, reviewerId: reviewer.id, reviewerKind: reviewer.kind,
        baseSha: pr.baseSha, headSha: pr.headSha, headRepoId: pr.headRepoId },
      value => { const current = snapshot(value); return current.revision !== revision && current.rows.some(row => same(row, reviewer)) === (action === 'add'); });
    clear();
    if (result) {
      setSelecting(false);
      setNote(action === 'add' ? '审核请求已发送。' : '审核请求已撤销。');
      await list.refetch();
    }
  }
  const readOnlyCapability = write.failure instanceof ApiFailure && ['REVIEWER_REQUESTS_DISABLED', 'REVIEWER_MANAGEMENT_DISABLED'].includes(write.failure.code || '');
  useEffect(() => { if (readOnlyCapability) setReadonly(true); }, [readOnlyCapability]);
  useEffect(() => {
    if (write.failure instanceof ApiFailure && write.failure.status === 409) void list.refetch();
  }, [write.failure, list.refetch]);

  async function recover(target: WorkflowTarget) {
    if (!active || target.number !== pr.number || !target.reviewerId || !target.reviewerKind || !target.name ||
        target.baseSha !== pr.baseSha || target.headSha !== pr.headSha || target.headRepoId !== pr.headRepoId) {
      throw Error('原审核版本目前无法核对，请保留记录并核对原 PR。');
    }
    const value = await read();
    const present = value.rows.some(row => same(row, { id: target.reviewerId!, key: target.name!, kind: target.reviewerKind!, label: '' }));
    return target.name + (present ? ' 当前在审核请求名单中。' : ' 当前不在审核请求名单中。');
  }
  if (!active && !write.pending) return null;
  const locked = write.busy || !!write.pending || list.isFetching || !!list.error;
  const canEdit = writable && !readonly;
  const rows = list.data?.rows || [];
  return <section className="collab-section pull-reviewers">
    <WorkflowRecovery write={write} read={recover} after={() => { clear(); if (open && active) void list.refetch(); }} noun="审核人修改" />
    {active && <details open={open} onToggle={event => setOpen(event.currentTarget.open)}>
      <summary>审核人</summary>
      {open && <div className="pull-reviewer-content">
        {list.isPending && <p role="status">正在读取审核请求…</p>}
        {list.error && <p role="alert" className="inline-error">{errorText(list.error)} <button type="button" className="text-link" disabled={list.isFetching} onClick={() => void list.refetch()}>重试</button></p>}
        {list.isSuccess && <><ul className="pull-reviewer-list">{rows.map(row => <li key={row.kind + ':' + row.id}>
          <span><small>{row.kind === 'team' ? '团队' : '个人'}</small> {row.label}</span>
          {canEdit && <button type="button" className="button secondary small" aria-label={'撤销 ' + row.label + ' 的审核请求'} disabled={locked} onClick={() => choose('remove', row)}>撤销请求</button>}
        </li>)}</ul>{!rows.length && <p className="muted">当前没有待处理的审核请求。</p>}
        {canEdit && <button type="button" className="button secondary small" disabled={locked} onClick={() => { setSelecting(!selecting); setPage(1); clear(); }}>{selecting ? '收起候选名单' : '请求审核'}</button>}</>}
        <button type="button" className="text-link" disabled={list.isFetching || write.busy || !!write.pending} onClick={() => { clear(); setPage(1); void list.refetch(); }}>重新读取审核名单</button>
        {selecting && canEdit && !list.error && !write.pending && <div className="pull-reviewer-candidates">
          {candidates.isPending && <p role="status">正在读取候选审核人…</p>}
          {candidates.error && <p role="alert" className="inline-error">{errorText(candidates.error)} <button type="button" className="text-link" onClick={() => void candidates.refetch()}>重试</button></p>}
          {candidates.isSuccess && <><CompactSelect label="选择审核人" value={change?.action === 'add' ? change.reviewer.kind + ':' + change.reviewer.id : ''}
            disabled={locked || candidates.isFetching} onChange={value => {
              const target = candidates.data.rows.find(row => row.kind + ':' + row.id === value);
              if (target) choose('add', target); else clear();
            }} options={[
              { value: '', label: '选择审核人' },
              ...candidates.data.rows.filter(row => !rows.some(current => same(row, current)))
                .map(row => ({ value: row.kind + ':' + row.id, label: row.label })),
            ]} />{!organization && <div className="collab-actions">
            <button type="button" className="button secondary small" disabled={page <= 1 || candidates.isFetching} onClick={() => { clear(); setPage(page - 1); }}>上一页审核人</button>
            <button type="button" className="button secondary small" disabled={!candidates.data.more || candidates.isFetching} onClick={() => { clear(); setPage(page + 1); }}>下一页审核人</button>
          </div>}</>}
        </div>}
        {canEdit && change && !write.pending && <div className="pull-reviewer-confirm">
          <label className="workflow-confirm"><input type="checkbox" checked={confirmed} disabled={locked || list.data?.revision !== change.revision} onChange={event => setConfirmed(event.target.checked)} />
            {change.action === 'add' ? '确认请求 ' : '确认撤销 '}{change.reviewer.label} 的审核</label>
          <button type="button" className="button primary" disabled={locked || !confirmed || list.data?.revision !== change.revision} onClick={() => void submit()}>{change.action === 'add' ? '发送审核请求' : '确认撤销请求'}</button>
        </div>}
        {write.error && <p role="alert" className="inline-error">{write.error}</p>}{note && <p role="status">{note}</p>}
      </div>}
    </details>}
  </section>;
}
