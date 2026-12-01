import { useId, useRef, useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import type { MeResponse, Repository } from '../shared/contracts';
import type { IssueTemplateSources } from '../shared/issue-template-sources';
import type { TemplateChange, TemplateManagementPreview } from '../shared/issue-template-management';
import { ApiFailure } from './api';
import AssistantMarkdown from './AssistantMarkdown';
import { CompactSelect } from './CompactSelect';
import {
  canManageTemplatePath, managementPath, matchesTemplateReceipt, previewTemplateChange, readTemplateSources,
  templateBlobSha, type TemplateManagementReceipt,
} from './template-management-api';
import { useWorkflowLeaveGuard, useWorkflowWrite, WorkflowRecovery } from './workflow-write';
import './repository-issue-templates.css';

type Props = { me: MeResponse; repo: Repository };
type Write = ReturnType<typeof useWorkflowWrite>;
type Draft = { baseline: IssueTemplateSources; change: TemplateChange };
const contentLabel = { create: '新建', update: '修改', delete: '删除' } as const;
const base = '.gitea/ISSUE_TEMPLATE/';
const starters = [
  { value: 'markdown', label: 'Markdown 模板', path: base + 'report.md', source: '---\nname: 问题报告\nabout: 记录问题和复现步骤\n---\n## 问题描述\n\n## 复现步骤\n' },
  { value: 'form', label: '结构化表单', path: base + 'form.yaml', source: 'name: 问题报告\ndescription: 收集复现信息\nbody:\n  - type: textarea\n    id: details\n    attributes:\n      label: 问题说明\n    validations:\n      required: true\n' },
  { value: 'config', label: '选择器设置', path: base + 'config.yaml', source: 'blank_issues_enabled: true\ncontact_links: []\n' },
];
const bytes = (value: string) => new TextEncoder().encode(value).length;
const knownChange = (error: unknown) => error instanceof ApiFailure && /CHANGED$/.test(error.code ?? '');

export default function RepositoryIssueTemplates({ me, repo }: Props) {
  const write = useWorkflowWrite(me, repo.id, 'issue-template-source', '模板修改');
  const cache = useQueryClient();
  const [draft, setDraft] = useState<Draft>();
  const [notice, setNotice] = useState('');
  const available = me.mode === 'gitea' && repo.permissions.read && repo.issuesEnabled !== false && !repo.empty;
  const writable = available && repo.permissions.write && !repo.archived;
  const data = useQuery({
    queryKey: ['issue-template-sources', me.user!.id, repo.id],
    queryFn: ({ signal }) => readTemplateSources(repo.id, signal),
    enabled: available, retry: false, gcTime: 0, refetchOnWindowFocus: false, refetchOnReconnect: false,
  });
  const { pending, busy } = write;
  const accessError = data.error instanceof ApiFailure && [401, 403, 404].includes(data.error.status);

  async function reload() {
    const result = await data.refetch({ throwOnError: true });
    if (!result.data) throw Error('暂时无法重新读取。');
    return result.data;
  }

  function saved(receipt: TemplateManagementReceipt) {
    setNotice('已' + contentLabel[receipt.change.operation] + ' ' + receipt.change.path + '，提交 ' + receipt.commitSha.slice(0, 12) + '。');
    setDraft(undefined);
    for (const key of ['issue-template-config', 'issue-creation-templates']) {
      void cache.invalidateQueries({ queryKey: [key, me.user!.id, repo.id] });
    }
    void data.refetch();
  }

  return <section className="repository-template-management">
    <div className="collab-toolbar">
      <h2>Issue 模板维护</h2>
      <Link className="text-link" to={'/repo/' + repo.id + '/issues'}>返回问题讨论</Link>
    </div>
    {available && <WorkflowRecovery write={write} noun="模板修改" read={async target => {
      if (!target.name || !canManageTemplatePath(target.name) || !target.baseBranch) throw Error('原目标记录不完整。');
      const current = await reload();
      const file = current.files.find(item => item.path === target.name);
      const output = current.defaultBranch !== target.baseBranch ? '默认分支已变更，当前读取的不是原分支。' :
        target.operation === 'delete' ? (file ? '仍可看到该文件。' : '当前快照中没有该文件。') :
          file?.sha && file.sha === target.reference ? '当前文件内容与候选内容一致。' : '当前文件内容与候选内容不一致或文件不可见。';
      return '当前默认分支 ' + current.defaultBranch + ' · 提交 ' + current.commitSha + '。' + output + ' 可在提交历史核对操作归属。';
    }} after={() => setDraft(undefined)} />}
    {write.error && <p role="alert" className="inline-error">{write.error}</p>}
    {notice && <p role="status" className="collab-notice">{notice}</p>}
    {!available ? <p className="muted">{me.mode === 'demo' ? '真实项目可读取和维护 Issue 模板。' : '此项目的模板源不可读取。'}</p> :
      data.isPending ? <p role="status">正在读取默认分支的模板源…</p> :
        data.error && (!draft || accessError) ? <p role="alert" className="inline-error">{data.error.message} <button type="button" className="text-link" onClick={() => void data.refetch()}>重新读取</button></p> :
          draft && writable ?
            <TemplateSourceEditor me={me} repo={repo} initial={draft} write={write} reload={reload} close={() => { setDraft(undefined); write.clearError(); }} saved={saved} /> :
            data.data && !data.error && <TemplateSourceList snapshot={data.data} writable={writable && !busy && !pending && !data.isFetching}
              open={change => { setNotice(''); write.clearError(); setDraft({ baseline: data.data, change }); }}
              reload={() => void data.refetch()} />}
  </section>;
}

function TemplateSourceList({ snapshot, writable, open, reload }: {
  snapshot: IssueTemplateSources;
  writable: boolean;
  open: (change: TemplateChange) => void;
  reload: () => void;
}) {
  const [viewing, setViewing] = useState('');
  const selected = snapshot.files.find(file => file.path === viewing) ?? snapshot.files[0];
  return <>
    <div className="collab-toolbar template-source-version">
      <p>默认分支 <code>{snapshot.defaultBranch}</code> · <code title={snapshot.commitSha}>{snapshot.commitSha.slice(0, 12)}</code></p>
      <div className="collab-actions">
        <button className="button secondary" type="button" onClick={reload}>重新读取</button>
        {writable && <button className="button primary" type="button" onClick={() => open({ operation: 'create', path: starters[0].path, source: starters[0].source })}>新建模板或配置</button>}
      </div>
    </div>
    {snapshot.files.length ? <div className="template-source-layout">
      <ul className="template-file-list" aria-label="模板候选文件">{snapshot.files.map(file => <li key={file.path}>
        <button type="button" className="text-link" aria-pressed={selected?.path === file.path} onClick={() => setViewing(file.path)}><code>{file.path}</code></button>
        <small>{snapshot.configCandidates.includes(file.path) ? '配置候选' : snapshot.legacyCandidates.includes(file.path) ? '传统模板候选' : file.nativeListed ? '已列入模板目录' : '候选文件'} · {file.size} B</small>
      </li>)}</ul>
      {selected && <section className="template-source-card" aria-label="模板源码">
        <div className="collab-toolbar"><h3><code>{selected.path}</code></h3>
          {writable && canManageTemplatePath(selected.path) && <div className="collab-actions">
            <button className="button secondary" type="button" onClick={() => open({ operation: 'update', path: selected.path, source: selected.source })}>编辑文件</button>
            <button className="text-link" type="button" onClick={() => open({ operation: 'delete', path: selected.path })}>删除文件</button>
          </div>}
        </div>
        <pre tabIndex={0}>{selected.source}</pre>
      </section>}
    </div> : <p className="muted">此分支还没有模板或配置文件。</p>}
  </>;
}

function TemplateSourceEditor({ me, repo, initial, write, reload, close, saved }: Props & {
  initial: Draft; write: Write; reload: () => Promise<IssueTemplateSources>; close: () => void; saved: (value: TemplateManagementReceipt) => void;
}) {
  const [draft, setDraft] = useState(initial);
  const [starter, setStarter] = useState('markdown');
  const [verified, setVerified] = useState<TemplateManagementPreview>();
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [refreshNeeded, setRefreshNeeded] = useState(false);
  const [latest, setLatest] = useState<IssueTemplateSources>();
  const submitted = useRef(false);
  const sending = useRef(false);
  const pathId = useId();
  const { baseline, change } = draft;
  const locked = busy || write.busy || !!write.pending;
  const original = initial.baseline.files.find(file => file.path === initial.change.path);
  const old = baseline.files.find(file => file.path === change.path);
  const dirty = change.operation !== 'delete' && (change.path !== initial.change.path || change.source !== ('source' in initial.change ? initial.change.source : ''));
  useWorkflowLeaveGuard(!submitted.current && dirty, busy || write.busy);

  function update(next: TemplateChange) {
    setDraft(prev => ({ ...prev, change: next }));
    setVerified(undefined); setConfirmed(false); setError('');
    write.clearError();
  }
  function choose(value: string) {
    const next = starters.find(option => option.value === value);
    if (next && (!dirty || window.confirm('切换初始内容会替换当前草稿。确认继续？'))) {
      setStarter(value);
      update({ operation: 'create', path: next.path, source: next.source });
    }
  }
  function leave() {
    if (!dirty || window.confirm('返回后，未提交的源码编辑将丢失。确认离开？')) close();
  }
  async function preview(event: FormEvent) {
    event.preventDefault();
    if (locked || sending.current || refreshNeeded) return;
    setError(''); setVerified(undefined); setConfirmed(false);
    if (!canManageTemplatePath(change.path)) { setError('请填写受支持的模板文件路径，例如 .gitea/ISSUE_TEMPLATE/report.md。'); return; }
    if ('source' in change && bytes(change.source) > 32768) { setError('单个源文件最多 32 KiB。'); return; }
    if (change.operation === 'create' && old) { setError('该文件已存在，请更改路径，或从列表打开并编辑。'); return; }
    if (change.operation === 'update' && change.source === old?.source) { setError('文件内容还没有变化。'); return; }
    sending.current = true;
    setBusy(true);
    try { setVerified(await previewTemplateChange(repo.id, me.csrfToken, baseline, change)); }
    catch (failure) {
      setRefreshNeeded(knownChange(failure));
      setError(failure instanceof Error ? failure.message : '无法预览模板修改。');
    } finally { setBusy(false); sending.current = false; }
  }
  async function recheck() {
    if (locked || sending.current) return;
    sending.current = true; setBusy(true); setVerified(undefined); setConfirmed(false);
    try {
      const current = await reload();
      const file = current.files.find(item => item.path === change.path);
      if ((change.operation === 'create') === !!file) {
        setError(change.operation === 'create' ? '此路径已被新文件占用。请复制候选内容，然后重新选择操作。' : '原文件已不在当前默认分支。请复制候选内容，然后重新选择操作。');
        setLatest(undefined); return;
      }
      if (current.defaultBranch !== baseline.defaultBranch || file?.sha !== old?.sha) {
        setLatest(current); setError('分支或原文件已改变。核对当前内容后，可以明确采用新基线。'); return;
      }
      setDraft({ change, baseline: current }); setLatest(undefined); setRefreshNeeded(false); setError('');
    } catch (failure) { setError(failure instanceof Error ? failure.message : '暂时无法重新读取。'); }
    finally { setBusy(false); sending.current = false; }
  }
  async function save() {
    if (locked || sending.current || !verified || !confirmed || refreshNeeded) return;
    const version = verified;
    sending.current = true; setBusy(true); setError('');
    try {
      let reference: string | undefined;
      if ('source' in version.change && globalThis.crypto?.subtle) reference = await templateBlobSha(version.change.source);
      const value = await write.run<TemplateManagementReceipt>(
        managementPath(repo.id) + '/submit',
        { baseRevision: version.baseRevision, change: version.change, expectedRevision: version.revision, confirm: true, nonAtomic: true },
        { operation: version.change.operation, name: version.change.path, baseBranch: version.branch, baseSha: version.baseSha, reference },
        receipt => matchesTemplateReceipt(receipt, version),
      );
      if (value) { submitted.current = true; saved(value); return; }
      setVerified(undefined); setConfirmed(false); setRefreshNeeded(true);
    } catch (failure) { setError(failure instanceof Error ? failure.message : '暂时无法提交。'); }
    finally { sending.current = false; setBusy(false); }
  }
  const keepCrlf = original?.source.includes('\r\n') && !original.source.replaceAll('\r\n', '').includes('\n');
  return <section>
    <div className="collab-toolbar"><h3>{contentLabel[change.operation]}模板源</h3><button className="button secondary" disabled={busy || write.busy} type="button" onClick={leave}>返回文件列表</button></div>
    <form className="collab-form wide template-source-form" onSubmit={preview}>
      {change.operation === 'create' && <div className="template-starter"><span>初始内容</span><CompactSelect label="初始内容" value={starter} options={starters} onChange={choose} disabled={locked} /></div>}
      <label htmlFor={pathId}>文件路径<input id={pathId} value={change.path} autoComplete="off" spellCheck={false} readOnly={change.operation !== 'create'} disabled={locked}
        onChange={event => { if (change.operation === 'create') update({ ...change, path: event.target.value }); }} /></label>
      {change.operation === 'delete' ? <p className="muted">确认后会在默认分支的当前版本移除该文件，Git 历史将保留。</p> :
        <label>模板或配置源码<textarea className="template-editor-input" rows={12} value={change.source} spellCheck={false} readOnly={locked}
          onChange={event => update({ ...change, source: keepCrlf ? event.target.value.replace(/\r?\n/g, '\r\n') : event.target.value })} /></label>}
      <div className="collab-actions"><button className="button primary" disabled={locked || refreshNeeded}>预览模板修改</button></div>
    </form>
    {error && <p role="alert" className="inline-error">{error}</p>}
    {refreshNeeded && !write.pending && <button className="button secondary" type="button" disabled={locked} onClick={() => void recheck()}>重新读取基线</button>}
    {latest && <section aria-label="当前基线内容" className="template-source-card">
      <h4>当前基线 · <code>{latest.defaultBranch}</code></h4>
      <pre tabIndex={0}>{latest.files.find(item => item.path === change.path)?.source ?? '此路径当前没有文件。'}</pre>
      <button type="button" className="button secondary" disabled={locked} onClick={() => {
        setDraft({ change, baseline: latest }); setLatest(undefined); setRefreshNeeded(false); setError(''); write.clearError();
      }}>采用当前基线，保留候选修改</button>
    </section>}
    {verified && <section className="template-source-card template-change-preview" aria-label="模板修改预览">
      <TemplateChangeSummary preview={verified} current={old?.source} />
      <label className="workflow-confirm"><input type="checkbox" checked={confirmed} disabled={locked} onChange={event => setConfirmed(event.target.checked)} />
        我已核对内容，同意提交到默认分支 {verified.branch}</label>
      <button type="button" className="button primary" disabled={locked || !confirmed || refreshNeeded} onClick={() => void save()}>{write.busy ? '正在提交…' : '确认提交模板修改'}</button>
    </section>}
  </section>;
}

function TemplateChangeSummary({ preview, current }: { preview: TemplateManagementPreview; current?: string }) {
  const { result, change } = preview;
  const template = result.kind === 'template' ? result.template : null;
  return <>
    <h4>模板修改预览</h4>
    <p>{contentLabel[change.operation]} <code>{change.path}</code> · <code>{preview.branch}</code> · 基线 <code>{preview.baseSha.slice(0, 12)}</code></p>
    {result.kind === 'config' && <div className="template-config-summary">
      <p>生效配置 <code>{result.selectedPath ?? '项目默认配置'}</code> · 空白表单 {result.config.blankIssuesEnabled ? '开放' : '关闭'}</p>
      {result.config.contactLinks.length > 0 && <ul>{result.config.contactLinks.map((link, index) => <li key={index}>{link.name} · {link.about} · <code>{link.url}</code></li>)}</ul>}
    </div>}
    {template && <><h5>{template.name}</h5>{template.about && <p>{template.about}</p>}{template.title && <p>预设标题 {template.title}</p>}
      {(template.labels.length > 0 || template.assignees.length > 0 || template.ref && template.ref !== 'refs/heads/') &&
        <p className="muted">模板建议 {[template.labels.join('、'), template.assignees.map(login => '@' + login).join('、'), template.ref === 'refs/heads/' ? '' : template.ref].filter(Boolean).join(' · ')}</p>}
      {template.content && <div className="collab-markdown"><AssistantMarkdown>{template.content}</AssistantMarkdown></div>}
      {template.fields && <ul>{template.fields.filter(field => field.formVisible !== false).map(field => <li key={field.id}>{field.type === 'markdown' ? '说明文字' : field.label + (field.required ? '（必填）' : '')}</li>)}</ul>}</>}
    {preview.selection?.legacyDefaultFileName && <p className="muted">会优先显示的传统模板 <code>{preview.selection.legacyDefaultFileName}</code></p>}
    <details>
      <summary>核对文件内容</summary>
      <div className="template-source-diff">{current !== undefined && <div><h5>当前版本</h5><pre tabIndex={0}>{current}</pre></div>}
        {'source' in change && <div><h5>提交版本</h5><pre tabIndex={0}>{change.source}</pre></div>}</div>
    </details>
  </>;
}
