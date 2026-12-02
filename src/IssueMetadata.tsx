import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { BoundedList, Discussion, IssueLabel, IssueMilestone, MeResponse, PageResult, Repository, User } from '../shared/contracts';
import { API, ApiFailure, request } from './api';
import { submitTemplatedIssue, templateFeatureOff, type TemplateIssueCreation } from './issue-template-ui-api';
import IssueAdvancedLabels from './IssueAdvancedLabels';
import { ordinaryLabel as ordinary } from './metadata-management-client';
import { useWorkflowWrite } from './workflow-write';
import './issue-metadata.css';

export type MetadataDraft = { labels: number[]; assignees: number[]; milestoneId: number | null };
export const emptyMetadata = (): MetadataDraft => ({ labels: [], assignees: [], milestoneId: null });
const root = (repo: Repository) => `/repos/${repo.id}`;
const issuePendingKey = (me: MeResponse, repo: Repository, scope: string) => `luojia:metadata-pending:${me.user!.id}:${repo.id}:${scope}`;
const setupKey = (me: MeResponse, repo: Repository, number: number) => `luojia:issue-setup:${me.user!.id}:${repo.id}:${number}`;
const unavailable = (error: unknown) => error instanceof ApiFailure && ['ISSUE_METADATA_DISABLED', 'UNSUPPORTED_ISSUE_METADATA'].includes(error.code || '');
function useRead<T>(me: MeResponse, path: string, enabled = true) {
  return useQuery({ queryKey: ['issue-metadata', me.user!.id, path], queryFn: ({ signal }) => request<T>(API + path, signal), enabled: enabled && me.mode === 'gitea', retry: false });
}
function ReadFailure({ error, retry }: { error: unknown; retry: () => void }) {
  return error ? unavailable(error) ? <p className="metadata-hint">此环境暂未开放该项设置。</p> : <p role="alert" className="inline-error">{error instanceof Error ? error.message : '读取失败'} <button type="button" className="text-link" onClick={retry}>重读</button></p> : null;
}
type Pending = { description: string; path: string; time: number };
function useMetadataWrite(me: MeResponse, repo: Repository, scope: string) {
  const key = issuePendingKey(me, repo, scope), lock = useRef(false), alive = useRef(true);
  const [pending, setPending] = useState<Pending | null>(() => { try { return JSON.parse(sessionStorage.getItem(key) || 'null'); } catch { return { description: '之前操作的结果', path: '', time: 0 }; } });
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  async function run(path: string, method: string, body: unknown, description: string, validate: (value: any) => boolean = value => value?.ok === true) {
    if (lock.current || pending || !alive.current) return null;
    lock.current = true; setBusy(true); setError('');
    try {
      const marker = { description, path, time: Date.now() }; sessionStorage.setItem(key, JSON.stringify(marker)); setPending(marker);
      const value = await request<any>(API + path, undefined, { method, headers: { 'X-CSRF-Token': me.csrfToken, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
      if (!validate(value)) throw Error('返回结果不完整，请核对当前信息。');
      sessionStorage.removeItem(key); setPending(null); return value;
    } catch (failure) {
      const unknown = !(failure instanceof ApiFailure) || failure.status >= 500 && !unavailable(failure) || /UNKNOWN|UNCERTAIN/.test(failure.code || '');
      if (!unknown) { sessionStorage.removeItem(key); setPending(null); }
      setError((unknown ? '结果待核对，可能已执行，请先重读；不会自动重试。' : '') + (failure instanceof Error ? failure.message : '操作失败'));
      return null;
    } finally { lock.current = false; setBusy(false); }
  }
  function acknowledge() { if (lock.current) return; sessionStorage.removeItem(key); setPending(null); setError(''); }
  return { run, pending, busy, error, acknowledge };
}
function PendingNotice({ operation, reread, canReread }: { operation: ReturnType<typeof useMetadataWrite>; reread: () => Promise<boolean>; canReread: boolean }) {
  const [read, setRead] = useState(false), [confirmed, setConfirmed] = useState(false);
  useEffect(() => { setRead(false); setConfirmed(false); }, [operation.pending?.time]);
  if (!operation.pending || operation.busy) return null;
  return <section className="metadata-pending" role="alert"><strong>上次操作的结果待核对</strong><p>{operation.pending.description}。请先查看当前信息，勿重复提交。</p>{canReread ? <><button type="button" className="button secondary" onClick={async () => { setConfirmed(false); setRead(await reread()); }}>重读当前信息</button>{read && <><label className="metadata-check"><input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} />我已核对上次操作结果，后续修改由我重新选择并确认</label><button type="button" className="button secondary" disabled={!confirmed} onClick={operation.acknowledge}>结束核对，允许后续操作</button></>}</> : <p>原属性暂未开放，请在协作空间核对并保留记录。</p>}</section>;
}
type Availability = { labels: boolean; assignees: boolean; milestone: boolean };
export function issueMetadataEnabled(me: MeResponse): Availability {
  const flags = me.collaborationFeatures?.issueMetadata;
  return { labels: flags?.labels !== false, assignees: flags?.assignees !== false, milestone: flags?.milestone !== false };
}
export function IssueMetadataFields({ me, repo, draft, change, disabled = false, availability = { labels: true, assignees: true, milestone: true } }: { me: MeResponse; repo: Repository; draft: MetadataDraft; change: (value: MetadataDraft) => void; disabled?: boolean; availability?: Availability }) {
  const [labelPage, setLabelPage] = useState(1), [milestonePage, setMilestonePage] = useState(1);
  const enabled = issueMetadataEnabled(me);
  const labels = useRead<PageResult<IssueLabel>>(me, `${root(repo)}/labels?page=${labelPage}`, enabled.labels), assignees = useRead<BoundedList<User>>(me, `${root(repo)}/assignees`, enabled.assignees), milestones = useRead<PageResult<IssueMilestone>>(me, `${root(repo)}/milestones?state=all&page=${milestonePage}`, enabled.milestone);
  const [name, setName] = useState(''), [color, setColor] = useState('3178c6'), [milestoneTitle, setMilestoneTitle] = useState(''), [creation, setCreation] = useState('');
  const catalogue = useMetadataWrite(me, repo, 'catalogue'), client = useQueryClient();
  const writable = repo.permissions.write && !repo.archived && !disabled && !catalogue.busy && !catalogue.pending;
  const flip = (key: 'labels' | 'assignees', id: number) => change({ ...draft, [key]: draft[key].includes(id) ? draft[key].filter(item => item !== id) : [...draft[key], id] });
  const cataloguePath = catalogue.pending?.path;
  const canRefresh = cataloguePath === root(repo) + '/labels' ? enabled.labels : cataloguePath === root(repo) + '/milestones' ? enabled.milestone : !cataloguePath && enabled.labels && enabled.milestone;
  const refresh = async () => {
    if (!canRefresh) return false;
    const path = cataloguePath;
    if (path === root(repo) + '/labels') return !(await labels.refetch()).error;
    if (path === root(repo) + '/milestones') return !(await milestones.refetch()).error;
    return (await Promise.all([labels.refetch(), milestones.refetch()])).every(result => !result.error);
  };
  const create = async (kind: 'label' | 'milestone') => {
    if (!(kind === 'label' ? enabled.labels : enabled.milestone)) return;
    const result = await catalogue.run(`${root(repo)}/${kind === 'label' ? 'labels' : 'milestones'}`, 'POST', kind === 'label' ? { name: name.trim(), color } : { title: milestoneTitle.trim() }, kind === 'label' ? `创建标签“${name.trim()}”` : `创建里程碑“${milestoneTitle.trim()}”`, value => Number.isSafeInteger(value?.id) && value.id > 0);
    if (!result) return;
    setCreation(kind === 'label' ? `标签“${result.name}”已创建，可在列表中选择。` : `里程碑“${result.title}”已创建，可在列表中选择。`);
    if (kind === 'label') setName(''); else setMilestoneTitle('');
    await client.invalidateQueries({ queryKey: ['issue-metadata', me.user!.id] });
  };
  if (me.mode !== 'gitea') return <p className="metadata-hint">示例环境暂不模拟真实标签、负责人和里程碑设置。</p>;
  return <div className="metadata-fields"><PendingNotice operation={catalogue} reread={refresh} canReread={canRefresh} />
    {enabled.labels && <fieldset><legend>标签 <small>已选 {draft.labels.length}</small></legend><ReadFailure error={labels.error} retry={() => labels.refetch()} />{labels.isPending ? <p role="status">正在读取标签…</p> : !labels.error && labels.data && <><div className="metadata-choices">{labels.data.items.map(label => <label key={label.id} className="metadata-check" title={!ordinary(label) ? '此标签只能在原生协作空间管理' : label.description}><input type="checkbox" checked={draft.labels.includes(label.id)} disabled={!writable || !availability.labels || !ordinary(label)} onChange={() => flip('labels', label.id)} /><i className="metadata-label-dot" style={{ backgroundColor: `#${label.color}` }} />{label.name}{!ordinary(label) && <small>原生管理</small>}</label>)}{!labels.data.items.length && <p className="metadata-hint">此页暂无标签。</p>}</div><div className="metadata-pages"><button type="button" disabled={labelPage === 1 || disabled} onClick={() => setLabelPage(labelPage - 1)}>上一页标签</button><span>第 {labelPage} 页</span><button type="button" disabled={!labels.data.hasMore || disabled} onClick={() => setLabelPage(labelPage + 1)}>下一页标签</button></div></>}</fieldset>}
    {enabled.assignees && <fieldset><legend>负责人 <small>已选 {draft.assignees.length}</small></legend><ReadFailure error={assignees.error} retry={() => assignees.refetch()} />{assignees.isPending ? <p role="status">正在读取负责人…</p> : !assignees.error && assignees.data && <div className="metadata-choices">{assignees.data.items.map(user => <label key={user.id} className="metadata-check"><input type="checkbox" checked={draft.assignees.includes(user.id)} disabled={!writable || !availability.assignees || !draft.assignees.includes(user.id) && draft.assignees.length >= 50} onChange={() => flip('assignees', user.id)} />{user.name} <code>@{user.login}</code></label>)}{!assignees.data.items.length && <p className="metadata-hint">当前没有可分配成员。</p>}</div>}</fieldset>}
    {enabled.milestone && <fieldset><legend>里程碑</legend><ReadFailure error={milestones.error} retry={() => milestones.refetch()} /><label>选择里程碑<select disabled={!writable || !availability.milestone || !!milestones.error || !milestones.data} value={draft.milestoneId ?? ''} onChange={event => change({ ...draft, milestoneId: event.target.value ? Number(event.target.value) : null })}><option value="">不指定里程碑</option>{draft.milestoneId !== null && !milestones.data?.items.some(item => item.id === draft.milestoneId) && <option value={draft.milestoneId}>已选里程碑 #{draft.milestoneId}（其他页）</option>}{milestones.data?.items.map(item => <option key={item.id} value={item.id}>{item.title}{item.state === 'closed' ? '（已关闭）' : ''}</option>)}</select></label>{milestones.data && <div className="metadata-pages"><button type="button" disabled={milestonePage === 1 || disabled} onClick={() => setMilestonePage(milestonePage - 1)}>上一页里程碑</button><span>第 {milestonePage} 页</span><button type="button" disabled={!milestones.data.hasMore || disabled} onClick={() => setMilestonePage(milestonePage + 1)}>下一页里程碑</button></div>}</fieldset>}
    {(enabled.labels || enabled.milestone) && repo.permissions.write && !repo.archived && <details className="metadata-catalogue"><summary>新建标签或里程碑</summary><div>{enabled.labels && <><label>新标签名称<input value={name} maxLength={50} onChange={event => setName(event.target.value)} disabled={!writable || !!labels.error} /></label><label>标签颜色<input value={color} maxLength={6} pattern="[a-fA-F0-9]{6}" onChange={event => setColor(event.target.value)} disabled={!writable || !!labels.error} placeholder="3178c6" /></label><button type="button" className="button secondary" disabled={!writable || !!labels.error || !labels.data || !name.trim() || !/^[a-f0-9]{6}$/i.test(color)} onClick={() => void create('label')}>创建标签</button></>}{enabled.milestone && <><label>新里程碑标题<input value={milestoneTitle} maxLength={100} onChange={event => setMilestoneTitle(event.target.value)} disabled={!writable || !!milestones.error} /></label><button type="button" className="button secondary" disabled={!writable || !!milestones.error || !milestones.data || !milestoneTitle.trim()} onClick={() => void create('milestone')}>创建里程碑</button></>}</div></details>}
    {catalogue.busy && <p role="status">正在保存目录信息…</p>}{catalogue.error && <p role="alert" className="inline-error">{catalogue.error}</p>}{creation && <p role="status" className="metadata-hint">{creation}</p>}
  </div>;
}
type Operation = { path: string; method: string; body?: unknown; description: string };
function changes(repo: Repository, number: number, before: MetadataDraft, after: MetadataDraft): Operation[] {
  const path = `${root(repo)}/issues/${number}`, result: Operation[] = [];
  for (const id of after.labels.filter(id => !before.labels.includes(id))) result.push({ path: path + '/labels', method: 'POST', body: { labelId: id }, description: `添加标签 #${id}` });
  for (const id of before.labels.filter(id => !after.labels.includes(id))) result.push({ path: path + `/labels/${id}`, method: 'DELETE', description: `移除标签 #${id}` });
  for (const id of after.assignees.filter(id => !before.assignees.includes(id))) result.push({ path: path + '/assignees', method: 'POST', body: { userId: id }, description: `分配负责人 #${id}` });
  for (const id of before.assignees.filter(id => !after.assignees.includes(id))) result.push({ path: path + `/assignees/${id}`, method: 'DELETE', description: `移除负责人 #${id}` });
  if (before.milestoneId !== after.milestoneId) result.push({ path: path + '/milestone', method: 'PUT', body: { milestoneId: after.milestoneId }, description: after.milestoneId === null ? '移除里程碑' : `设置里程碑 #${after.milestoneId}` });
  return result;
}
export function useCreateIssue(me: MeResponse, repo: Repository) {
  const navigate = useNavigate(), client = useQueryClient(), key = issuePendingKey(me, repo, 'create-issue'), lock = useRef(false), alive = useRef(true);
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [pending, setPending] = useState(() => { try { return !!sessionStorage.getItem(key); } catch { return true; } });
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  async function submit(title: string, body: string, draft: MetadataDraft, template?: TemplateIssueCreation) {
    if (lock.current || pending) return;
    lock.current = true; setBusy(true); setError('');
    let issue: Pick<Discussion, 'number'> | null = null;
    try {
      sessionStorage.setItem(key, JSON.stringify({ description: title, time: Date.now() })); setPending(true);
      const created = template
        ? { number: await submitTemplatedIssue(repo.id, me.csrfToken, template) }
        : await request<Discussion>(`${API}${root(repo)}/issues`, undefined, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': me.csrfToken }, body: JSON.stringify({ title, body }) });
      if (!Number.isSafeInteger(created?.number) || created.number <= 0) throw Error('创建结果待核对，请查看问题列表。');
      issue = created;
      sessionStorage.removeItem(key); setPending(false);
      const enabled = issueMetadataEnabled(me);
      const plan = template ? [] : changes(repo, issue.number, emptyMetadata(), {
        labels: enabled.labels ? draft.labels : [],
        assignees: enabled.assignees ? draft.assignees : [],
        milestoneId: enabled.milestone ? draft.milestoneId : null,
      });
      if (plan.length) sessionStorage.setItem(setupKey(me, repo, issue.number), JSON.stringify({ message: '问题已创建，属性设置需要核对；请查看当前信息，不要重复创建问题。', draft }));
      let complete = true;
      for (const operation of plan) {
        if (!alive.current) { complete = false; break; }
        const pendingKey = issuePendingKey(me, repo, String(issue.number));
        sessionStorage.setItem(pendingKey, JSON.stringify({ description: operation.description, path: operation.path, time: Date.now() }));
        try {
          const value = await request<{ ok: true }>(API + operation.path, undefined, { method: operation.method, headers: { 'X-CSRF-Token': me.csrfToken, ...(operation.body === undefined ? {} : { 'Content-Type': 'application/json' }) }, ...(operation.body === undefined ? {} : { body: JSON.stringify(operation.body) }) });
          if (value?.ok !== true) throw Error('设置结果待核对。');
          sessionStorage.removeItem(pendingKey);
        } catch (failure) {
          complete = false;
          if (failure instanceof ApiFailure && failure.status < 500 && !/UNKNOWN|UNCERTAIN/.test(failure.code || '')) sessionStorage.removeItem(pendingKey);
          sessionStorage.setItem(setupKey(me, repo, issue.number), JSON.stringify({ message: '问题已创建，部分属性尚未设置或结果待核对。请查看当前信息，不要重复创建问题。', draft }));
          break;
        }
      }
      if (complete) sessionStorage.removeItem(setupKey(me, repo, issue.number));
      for (const name of ['collaboration', 'workspace', 'issue-metadata']) void client.invalidateQueries({ queryKey: [name] });
      if (alive.current) navigate(`/repo/${repo.id}/issues/${issue.number}`);
    } catch (failure) {
      if (!issue && failure instanceof ApiFailure && !/UNKNOWN|UNCERTAIN/.test(failure.code || '') && (failure.status < 500 || template && templateFeatureOff(failure))) { sessionStorage.removeItem(key); setPending(false); }
      if (issue) { if (alive.current) navigate(`/repo/${repo.id}/issues/${issue.number}`); }
      else {
        setError(failure instanceof Error ? failure.message : '操作未完成');
        return failure instanceof ApiFailure ? failure.code : undefined;
      }
    } finally { lock.current = false; setBusy(false); }
  }
  function acknowledge() { if (lock.current) return; sessionStorage.removeItem(key); setPending(false); setError(''); }
  return { submit, busy, error, pending, acknowledge };
}
export function PendingIssueCreation({ me, repo, operation }: { me: MeResponse; repo: Repository; operation: ReturnType<typeof useCreateIssue> }) {
  const recent = useRead<PageResult<Discussion>>(me, `${root(repo)}/issues?state=all&page=1`, false);
  const [read, setRead] = useState(false), [confirmed, setConfirmed] = useState(false);
  if (!operation.pending || operation.busy) return null;
  return <section className="metadata-pending" role="alert"><strong>上次创建结果待核对。</strong><p>请核对已有问题，避免重复创建。重读不会重新提交。</p><Link target="_blank" rel="noopener" to={`/repo/${repo.id}/issues?state=all`}>查看问题列表</Link><button type="button" className="button secondary" disabled={recent.isFetching} onClick={async () => { setRead(false); setConfirmed(false); const result = await recent.refetch(); setRead(!result.error); }}>读取最近问题</button><ReadFailure error={recent.error} retry={() => { setRead(false); void recent.refetch().then(result => setRead(!result.error)); }} />{read && <><p>以下仅为第一页；较早的问题请在完整列表中核对。</p><ul>{recent.data?.items.map(item => <li key={item.number}><Link to={`/repo/${repo.id}/issues/${item.number}`}>#{item.number} {item.title}</Link></li>)}</ul><label className="metadata-check"><input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} />我已核对已有问题，之后会手动决定是否创建，避免重复</label><button type="button" className="button secondary" disabled={!confirmed} onClick={operation.acknowledge}>结束创建核对</button></>}</section>;
}
export function IssueMetadataPanel({ me, repo, number }: { me: MeResponse; repo: Repository; number: number }) {
  const enabled = issueMetadataEnabled(me);
  const labels = useRead<BoundedList<IssueLabel>>(me, `${root(repo)}/issues/${number}/labels`, enabled.labels), assignees = useRead<BoundedList<User>>(me, `${root(repo)}/issues/${number}/assignees`, enabled.assignees), milestone = useRead<{ milestone: IssueMilestone | null }>(me, `${root(repo)}/issues/${number}/milestone`, enabled.milestone);
  const [draft, setDraft] = useState<MetadataDraft>(emptyMetadata), [saving, setSaving] = useState(false), [saved, setSaved] = useState(''), [setup, setSetup] = useState(() => { try { return JSON.parse(sessionStorage.getItem(setupKey(me, repo, number)) || 'null')?.message || ''; } catch { return '之前的问题属性设置需要核对。'; } });
  const operation = useMetadataWrite(me, repo, String(number)), client = useQueryClient(), saveLock = useRef(false);
  const advanced = useWorkflowWrite(me, repo.id, 'issue-advanced-labels-' + number, '标签绑定');
  const advancedLocked = advanced.busy || !!advanced.pending;
  const availability = { labels: enabled.labels && !!labels.data && !labels.error, assignees: enabled.assignees && !!assignees.data && !assignees.error, milestone: enabled.milestone && !!milestone.data && !milestone.error };
  const settled = (!enabled.labels || !labels.isPending) && (!enabled.assignees || !assignees.isPending) && (!enabled.milestone || !milestone.isPending);
  const ready = settled && Object.values(availability).some(Boolean);
  const snapshot = (): MetadataDraft => ({ labels: availability.labels ? labels.data!.items.map(item => item.id) : [], assignees: availability.assignees ? assignees.data!.items.map(item => item.id) : [], milestoneId: availability.milestone ? milestone.data!.milestone?.id ?? null : null });
  const regularDirty = ready && changes(repo, number, snapshot(), draft).length > 0;
  useEffect(() => { if (settled && !saving) setDraft(snapshot()); }, [labels.data, labels.error, assignees.data, assignees.error, milestone.data, milestone.error, enabled.labels, enabled.assignees, enabled.milestone, settled, saving]);
  const pendingPath = operation.pending?.path || '';
  const pendingField = pendingPath.includes('/labels') ? 'labels' : pendingPath.includes('/assignees') ? 'assignees' : pendingPath.includes('/milestone') ? 'milestone' : undefined;
  const canReread = pendingField ? enabled[pendingField] : Object.values(enabled).every(Boolean);
  async function reread() {
    if (operation.pending && !canReread) return false;
    const values = await Promise.all([enabled.labels ? labels.refetch() : null, enabled.assignees ? assignees.refetch() : null, enabled.milestone ? milestone.refetch() : null]);
    if (!operation.pending) return values.every(item => !item?.error);
    const relevant = pendingField === 'labels' ? [values[0]] : pendingField === 'assignees' ? [values[1]] : pendingField === 'milestone' ? [values[2]] : values;
    return relevant.every(item => item && !item.error);
  }
  async function save() {
    if (!ready || saveLock.current || operation.pending || advancedLocked) return;
    saveLock.current = true;
    setSaving(true); setSaved('');
    const before = snapshot();
    const after = { labels: availability.labels ? draft.labels : before.labels, assignees: availability.assignees ? draft.assignees : before.assignees, milestoneId: availability.milestone ? draft.milestoneId : before.milestoneId };
    let complete = true;
    try { for (const item of changes(repo, number, before, after)) { if (!await operation.run(item.path, item.method, item.body, item.description)) { complete = false; break; } } }
    finally { await reread(); saveLock.current = false; setSaving(false); await client.invalidateQueries({ queryKey: ['collaboration', me.user!.id] }); }
    if (complete) { setSaved('问题属性已保存。'); sessionStorage.removeItem(setupKey(me, repo, number)); setSetup(''); }
  }
  if (me.mode !== 'gitea' || !Object.values(enabled).some(Boolean) && !setup && !operation.pending && !advanced.pending) return null;
  return <section className="issue-metadata-panel" aria-label="问题属性"><h3>问题属性</h3>{setup && <p role="alert" className="metadata-pending">{setup}</p>}
    <div className="metadata-current">{enabled.labels && <div><strong>标签</strong><ReadFailure error={labels.error} retry={() => labels.refetch()} />{labels.isPending ? '读取中…' : availability.labels && (labels.data!.items.length ? labels.data!.items.map(item => <span className="metadata-chip" key={item.id}><i className="metadata-label-dot" style={{ backgroundColor: `#${item.color}` }} />{item.name}</span>) : <span className="metadata-hint">未设置</span>)}</div>}{enabled.assignees && <div><strong>负责人</strong><ReadFailure error={assignees.error} retry={() => assignees.refetch()} />{assignees.isPending ? '读取中…' : availability.assignees && (assignees.data!.items.length ? assignees.data!.items.map(item => <span className="metadata-chip" key={item.id}>{item.name} <code>@{item.login}</code></span>) : <span className="metadata-hint">未分配</span>)}</div>}{enabled.milestone && <div><strong>里程碑</strong><ReadFailure error={milestone.error} retry={() => milestone.refetch()} />{milestone.isPending ? '读取中…' : availability.milestone && <span>{milestone.data!.milestone?.title || '未设置'}</span>}</div>}</div>
    <PendingNotice operation={operation} reread={reread} canReread={canReread} />
    {Object.values(enabled).some(Boolean) && repo.permissions.write && !repo.archived && <details className="metadata-editor"><summary>编辑标签、负责人和里程碑</summary><IssueMetadataFields me={me} repo={repo} draft={draft} availability={availability} change={value => { setDraft(value); setSaved(''); }} disabled={!ready || saving || !!operation.pending || advancedLocked} /><p className="metadata-hint">各项依次保存；若中途失败，已完成的设置会保留，并重新读取当前信息。</p><div className="collab-actions"><button type="button" className="button primary" disabled={!ready || saving || !!operation.pending || advancedLocked} onClick={() => void save()}>{saving ? '正在保存属性…' : '保存问题属性'}</button>
      {regularDirty && <button type="button" className="text-link" disabled={saving || !!operation.pending || advancedLocked} onClick={() => setDraft(snapshot())}>清除未保存的属性改动</button>}</div></details>}
    {enabled.labels && <IssueAdvancedLabels me={me} repo={repo} number={number} current={availability.labels && !labels.isFetching ? labels.data?.items : undefined}
      blocked={saving || !!operation.pending || regularDirty} write={advanced} changed={() => { void labels.refetch(); void client.invalidateQueries({ queryKey: ['collaboration', me.user!.id] }); }} />}
    {!enabled.labels && advanced.pending && <p className="metadata-pending" role="alert">有标签绑定结果待核对，请在协作空间核对原操作。</p>}
    {operation.error && <p role="alert" className="inline-error">{operation.error}</p>}{saved && <p role="status">{saved}</p>}
  </section>;
}
