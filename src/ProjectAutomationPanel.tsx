import { useState, type FormEvent } from 'react';
import type { BoundedList, MeResponse, Repository, User } from '../shared/contracts';
import type { ProjectAutomationAcknowledgement, ProjectAutomationConfiguration, ProjectAutomationStatus } from '../shared/project-automation';
import type { ProjectFieldSchema } from '../shared/project-custom-fields';
import { API, ApiFailure, request } from './api';
import { CompactSelect } from './CompactSelect';
import { useBoardRead } from './RepositoryProjects';
import { useWorkflowLeaveGuard, useWorkflowWrite, WorkflowRecovery } from './workflow-write';

function statusFor(raw: unknown, actorId: number) {
  const value = raw as ProjectAutomationStatus;
  if (value?.actorId !== actorId || !Number.isSafeInteger(value.currentFieldRevision) || value.currentFieldRevision < 0 ||
      value.workerManagedExternally !== true || (value.policy && (value.policy.actor !== actorId ||
        !Array.isArray(value.policy.iterations) || !Number.isSafeInteger(value.policy.revision)))) {
    throw Error('未收到当前执行身份的规则状态。');
  }
  return value;
}

function assignable(raw: unknown) {
  const value = raw as BoundedList<User>;
  if (value?.complete !== true || !Array.isArray(value.items) ||
      value.items.some(user => !Number.isSafeInteger(user?.id) || user.id <= 0 || typeof user.login !== 'string')) {
    throw Error('未收到完整的可分配成员列表。');
  }
  return value.items;
}

export default function ProjectAutomationPanel({ me, repo, projectId, schema, refreshFields }: {
  me: MeResponse; repo: Repository; projectId: number; schema?: ProjectFieldSchema; refreshFields(): void;
}) {
  const actor = me.user!;
  const root = `/repos/${repo.id}/projects/${projectId}/automation`;
  const readStatus = (raw: unknown) => statusFor(raw, actor.id);
  const status = useBoardRead(me, root, readStatus, true);
  const canWrite = !!me.collaborationFeatures?.webWrite;
  const candidates = useBoardRead(me, `/repos/${repo.id}/assignees`, assignable, !!status.data && canWrite);
  const write = useWorkflowWrite(me, repo.id, `projects-automation:${me.giteaUrl}:${repo.owner}/${repo.name}:${projectId}`, '自动规则');
  const [notice, setNotice] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const failure = write.failure instanceof ApiFailure ? write.failure : undefined;
  const denied = !!failure && [401, 403, 404].includes(failure.status);
  const value = denied ? undefined : status.data;
  const stale = !!value && schema?.revision !== value.currentFieldRevision;
  const blocked = !canWrite || write.busy || !!write.pending || stale || failure?.status === 409;
  function refresh() {
    status.refresh();
    candidates.refresh();
    refreshFields();
    write.clearError();
    setConfirmed(false);
  }
  async function acknowledge() {
    if (!value?.pending || !confirmed || blocked) return;
    const { key, ruleRevision } = value.pending;
    setConfirmed(false);
    setNotice('');
    const result = await write.run<ProjectAutomationAcknowledgement>(root + '/acknowledge',
      { eventKey: key, fieldRevision: value.currentFieldRevision, ruleRevision, actorId: actor.id, confirm: true },
      { operation: 'acknowledge', name: '待核对执行记录', projectId, reference: key, revision: ruleRevision },
      response => response?.receipt?.key === key && response.receipt.status === 'acknowledged' &&
        response.repeatsEffect === false && response.originalAuthorizationCertified === false);
    if (result) {
      setNotice('已记录对当前状态的核对。');
      refresh();
    }
  }
  async function save(input: ProjectAutomationConfiguration) {
    setNotice('');
    const result = await write.run<ProjectAutomationStatus>(root + '/configure', input,
      { operation: 'configure', name: '看板自动规则配置', projectId, revision: input.revision },
      raw => {
        const policy = readStatus(raw).policy;
        return !!policy && policy.revision === input.revision + 1 && policy.enabled === input.enabled &&
          policy.defaults === input.defaults && policy.assignee?.id === input.assignee?.id &&
          policy.assignee?.login === input.assignee?.login && policy.iterations.length === input.iterations.length &&
          policy.iterations.every(id => input.iterations.includes(id));
      });
    if (result) {
      setNotice('规则配置已保存。');
      refresh();
    }
  }
  return <section className="project-editor" aria-label="看板自动规则">
    <div className="project-editor-heading"><h3>自动规则</h3>
      <button type="button" className="button secondary small" disabled={status.loading || write.busy}
        onClick={() => { setNotice(''); refresh(); }}>重新读取</button></div>
    <p className="project-hint">规则应用于启用后加入看板的任务，由服务器的执行服务处理。</p>
    {status.loading && <p role="status">正在读取自动规则…</p>}
    {status.error ? <p className="inline-error" role="alert">{status.error instanceof Error ? status.error.message : '无法读取自动规则。'}</p> : null}
    {write.error && <p className="inline-error" role="alert">{write.error}</p>}
    {notice && <p className="project-receipt" role="status">{notice}</p>}
    <WorkflowRecovery write={write} noun="自动规则" after={refresh} read={async target => {
      if (target.projectId !== projectId || !['configure', 'acknowledge'].includes(target.operation)) throw Error('原操作缺少可核对的看板身份。');
      const latest = readStatus(await request(API + root, undefined, { cache: 'no-store' }));
      if (target.operation === 'acknowledge') return latest.pending?.key === target.reference
        ? '原记录仍待核对，请核对任务当前状态。' : '原记录当前不在待核对列表中，请核对后再继续。';
      if (!latest.policy) return '当前未找到自动规则。';
      const policy = latest.policy;
      const fields = policy.iterations.map(id => schema?.fields.find(field => field.id === id)?.name ?? id).join('、');
      return `当前版本 ${policy.revision}（原版本 ${target.revision}），${policy.enabled ? '已启用' : '已停用'}。默认值补缺${policy.defaults ? '已开启' : '已关闭'}，迭代 ${fields || '无'}，负责人 ${policy.assignee ? '@' + policy.assignee.login : '无'}。`;
    }} />
    {value && <>
      <p className="project-hint">{value.policy ? `规则${value.policy.enabled ? '已启用' : '已停用'} · 版本 ${value.policy.revision}` : '尚未配置规则'} · 执行身份 @{actor.login}</p>
      {(schema && stale || failure?.status === 409) && <p className="project-conflict" role="status">规则或字段版本需要核对，请重新读取后提交。</p>}
      {value.pending && <div className="project-conflict">
        <strong>执行记录待核对</strong>
        <p>这条记录需要人工核对后，执行服务才能处理后续事件。</p>
        {value.pending.assignment && <a href={`/repo/${repo.id}/${value.pending.assignment.kind === 'pull' ? 'pulls' : 'issues'}/${value.pending.assignment.number}`}>
          打开任务 #{value.pending.assignment.number}</a>}
        {canWrite && <>
          <label className="project-check"><input type="checkbox" checked={confirmed}
            onChange={event => setConfirmed(event.target.checked)} />我已查看当前状态，仅记录本次核对</label>
          <button type="button" className="button secondary" disabled={!confirmed || blocked}
            onClick={() => void acknowledge()}>记录核对结果</button>
        </>}
      </div>}
      {schema && <AutomationForm key={status.key} value={value} schema={schema} me={me}
        candidates={candidates.data} failedCandidates={!!candidates.error}
        blocked={blocked || !!value.pending} save={save} saving={write.busy} />}
    </>}
  </section>;
}

function AutomationForm({ value, schema, me, candidates, failedCandidates, blocked, saving, save }: {
  value: ProjectAutomationStatus; schema: ProjectFieldSchema; me: MeResponse; candidates?: User[];
  failedCandidates: boolean; blocked: boolean; saving: boolean; save(input: ProjectAutomationConfiguration): Promise<void>;
}) {
  const rules = me.collaborationFeatures!.projectAutomation!;
  const original = value.policy;
  const [enabled, setEnabled] = useState(original?.enabled ?? false);
  const [defaults, setDefaults] = useState(original?.defaults ?? false);
  const [iterations, setIterations] = useState(original?.iterations ?? []);
  const [assignee, setAssignee] = useState(original?.assignee?.id ?? 0);
  const [confirmation, setConfirmation] = useState('');
  const fields = schema.fields.filter(field => !field.archived &&
    (rules.iterations && field.type === 'iteration' || rules.recurring && field.type === 'recurring_iteration'));
  const missing = iterations.filter(id => !fields.some(field => field.id === id));
  const candidate = candidates?.find(user => user.id === assignee);
  const selected = candidate ?? (assignee === original?.assignee?.id ? original.assignee : undefined);
  const validAssignee = !assignee || !!selected && (!enabled || !!candidate);
  const invalid = (!defaults && !iterations.length && !assignee) || !validAssignee ||
    enabled && (defaults && !rules.defaults || !!missing.length);
  const dirty = enabled !== (original?.enabled ?? false) || defaults !== (original?.defaults ?? false) ||
    assignee !== (original?.assignee?.id ?? 0) || iterations.length !== (original?.iterations.length ?? 0) ||
    iterations.some(id => !original?.iterations.includes(id));
  const selection = JSON.stringify([enabled, defaults, iterations, assignee, selected?.login]);
  const confirmed = !!confirmation && confirmation === selection;
  useWorkflowLeaveGuard(dirty, saving);
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!dirty || !confirmed || blocked || invalid) return;
    setConfirmation('');
    void save({ revision: original?.revision ?? 0, fieldRevision: value.currentFieldRevision, actorId: value.actorId,
      confirm: true, defaults, iterations, enabled, ...(selected ? { assignee: { id: selected.id, login: selected.login } } : {}) });
  }
  return <form aria-label="配置看板规则" onSubmit={submit}>
    <fieldset disabled={blocked}>
      <label className="project-check"><input type="checkbox" checked={enabled} onChange={event => setEnabled(event.target.checked)} />启用自动规则</label>
      {(rules.defaults || defaults) && <label className="project-check"><input type="checkbox" checked={defaults}
        onChange={event => setDefaults(event.target.checked)} />为未填写的字段补上默认值</label>}
      {!!(fields.length || missing.length) && <fieldset>
        <legend>按任务加入日期分配迭代</legend>
        {fields.map(field => <label className="project-check" key={field.id}><input type="checkbox" checked={iterations.includes(field.id)}
          onChange={event => setIterations(event.target.checked ? [...iterations, field.id] : iterations.filter(id => id !== field.id))} />{field.name}</label>)}
        {missing.map(id => <label className="project-check" key={id}>
          <input type="checkbox" checked onChange={() => setIterations(iterations.filter(fieldId => fieldId !== id))} />
          {schema.fields.find(field => field.id === id)?.name ?? id}（不可用，取消后移除）</label>)}
      </fieldset>}
      <div className="project-query-grid">
        <label>仅在没有负责人的任务上分配成员
          <CompactSelect label="自动分配负责人" disabled={blocked || (!candidates && !assignee)} value={String(assignee)}
            onChange={id => setAssignee(Number(id))} options={[
              { value: '0', label: '不分配' },
              ...(candidates ?? []).map(user => ({ value: String(user.id), label: `@${user.login}` })),
              ...(original?.assignee && !candidates?.some(user => user.id === original.assignee?.id)
                ? [{ value: String(original.assignee.id), label: `@${original.assignee.login}（当前不可选）` }] : []),
            ]} />
        </label>
      </div>
      {failedCandidates && <p className="project-hint">负责人列表读取失败。可重新读取后选择成员。</p>}
      {!validAssignee && <p className="project-hint">请从当前可分配成员中选择负责人，或取消分配。</p>}
      <label className="project-check"><input type="checkbox" checked={confirmed} disabled={!dirty || invalid}
        onChange={event => setConfirmation(event.target.checked ? selection : '')} />确认由 @{me.user!.login} 执行上述规则</label>
      <button type="submit" className="button primary" disabled={!dirty || !confirmed || invalid}>保存规则</button>
    </fieldset>
  </form>;
}
