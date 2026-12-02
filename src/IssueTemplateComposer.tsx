import { useId, useRef, useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { IssueFormField } from '../shared/issue-forms';
import type { MeResponse, Repository } from '../shared/contracts';
import type { TemplateIssueMetadata } from '../shared/template-metadata';
import { ApiFailure } from './api';
import AssistantMarkdown from './AssistantMarkdown';
import { CompactSelect } from './CompactSelect';
import { focusField, FormErrorSummary, FieldError } from './FormFeedback';
import { emptyMetadata, type useCreateIssue } from './IssueMetadata';
import {
  previewIssueCreation, previewIssueCreationWithMetadata, readIssueCreationTemplates, templateFeatureOff,
  type IssueCreationTemplate, type TemplateAnswers, type TemplateIssueCreation, type TemplateIssueInput,
} from './issue-template-ui-api';
import './issue-template-composer.css';

type Operation = ReturnType<typeof useCreateIssue>;
type Context = { me: MeResponse; repo: Repository; operation: Operation };
const byteLength = (value: string) => new TextEncoder().encode(value).length;
const formKinds = [{ id: 'form', label: '结构化表单' }, { id: 'markdown', label: 'Markdown 模板' }] as const;

export default function IssueTemplateComposer({ me, repo, operation, blank }: Context & { blank?: () => void }) {
  const [selected, setSelected] = useState<IssueCreationTemplate>();
  const availability = me.collaborationFeatures?.issueTemplates;
  const read = (kind: TemplateIssueInput['kind'], signal: AbortSignal) => readIssueCreationTemplates(repo.id, kind, signal);
  const forms = useQuery({ queryKey: ['issue-creation-templates', me.user!.id, repo.id, 'form'], queryFn: ({ signal }) => read('form', signal), enabled: availability?.form !== false, retry: false, gcTime: 0, refetchOnWindowFocus: false });
  const markdown = useQuery({ queryKey: ['issue-creation-templates', me.user!.id, repo.id, 'markdown'], queryFn: ({ signal }) => read('markdown', signal), enabled: availability?.markdown !== false, retry: false, gcTime: 0, refetchOnWindowFocus: false });
  const locked = operation.busy || operation.pending;
  if (selected && availability?.[selected.kind] !== false) return <TemplateEditor key={selected.kind + ':' + selected.value.fileName + ':' + selected.revision} me={me} repo={repo} operation={operation}
    template={selected} chooseAgain={() => { setSelected(undefined); if (availability?.form !== false) void forms.refetch(); if (availability?.markdown !== false) void markdown.refetch(); }} blank={blank} />;
  return <section className="issue-template-picker" aria-labelledby="issue-template-picker-title">
    <div className="collab-toolbar"><h3 id="issue-template-picker-title">选择问题模板</h3>{blank && <button type="button" className="button secondary" disabled={operation.busy} onClick={blank}>返回空白表单</button>}</div>
    {formKinds.filter(kind => availability?.[kind.id] !== false).map(kind => {
      const catalog = kind.id === 'form' ? forms : markdown;
      return <section key={kind.id} aria-label={kind.label}>
        <h4>{kind.label}</h4>
        {catalog.isPending ? <p role="status">正在读取…</p> : catalog.error ?
          templateFeatureOff(catalog.error) ? <p className="muted">当前环境未开放{kind.label}。</p> :
            <p role="alert" className="inline-error">{catalog.error.message} <button className="text-link" type="button" onClick={() => void catalog.refetch()}>重新读取</button></p>
          : catalog.data?.length ? <ul className="issue-template-options">{catalog.data.map(template => <li key={template.value.fileName}>
            <button className="issue-template-option" type="button" disabled={locked} onClick={() => setSelected(template)}>
              <strong>{template.value.name}</strong>
              {template.value.about && <span>{template.value.about}</span>}
              <code>{template.value.fileName}</code>
            </button>
          </li>)}</ul> : <p className="muted">此项目没有{kind.label}。</p>}
      </section>;
    })}
  </section>;
}

function TemplateEditor({ template, me, repo, operation, chooseAgain, blank }: Context & {
  template: IssueCreationTemplate;
  chooseAgain: () => void;
  blank?: () => void;
}) {
  const [title, setTitle] = useState(template.value.title);
  const initialBody = template.kind === 'markdown' ? template.value.content : '';
  const [body, setBody] = useState(initialBody);
  const [answers, setAnswers] = useState<TemplateAnswers>({});
  const [checked, setChecked] = useState<TemplateIssueCreation>();
  const [busy, setBusy] = useState(false);
  const [issue, setIssue] = useState<{ id: string; message: string }>();
  const [failure, setFailure] = useState<Error>();
  const [stale, setStale] = useState(false);
  const [applyMetadata, setApplyMetadata] = useState(false);
  const previewLock = useRef(false);
  const id = useId();
  const titleId = id + '-title';
  const fields = template.kind === 'form' ? template.value.fields.filter(field => field.formVisible !== false) : [];
  const locked = busy || operation.busy || operation.pending;
  const dirty = title !== template.value.title || body !== initialBody || Object.keys(answers).length > 0;
  const [submitted, setSubmitted] = useState(false);

  function invalidate() { setChecked(undefined); setIssue(undefined); setFailure(undefined); setSubmitted(false); }
  function change(field: string, value: TemplateAnswers[string]) {
    setAnswers(previous => ({ ...previous, [field]: value }));
    invalidate();
  }
  function leave(action: () => void) {
    if (!dirty || window.confirm('切换表单会清空当前模板中填写的内容。确认继续？')) action();
  }
  function invalid(fieldId: string, message: string) { setIssue({ id: fieldId, message }); focusField(fieldId); }

  async function preview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (locked || previewLock.current || stale) return;
    invalidate();
    if (!title.trim() || byteLength(title) > 200) { invalid(titleId, '请填写标题，最多 200 字节。'); return; }
    if (template.kind === 'markdown' && byteLength(body) > 32768) { invalid(id + '-body', '正文最多 32 KiB。'); return; }
    for (const field of fields) {
      const message = validateAnswer(field, answers[field.id]);
      if (message) { invalid(id + '-' + field.id, message); return; }
    }
    const common = { fileName: template.value.fileName, expectedRevision: template.revision, title };
    const input: TemplateIssueInput = template.kind === 'form' ? { kind: 'form', data: { ...common, answers } } : { kind: 'markdown', data: { ...common, body } };
    previewLock.current = true;
    setBusy(true);
    try {
      setChecked(applyMetadata && repo.permissions.write
        ? await previewIssueCreationWithMetadata(repo.id, me.csrfToken, input)
        : { input, preview: await previewIssueCreation(repo.id, me.csrfToken, input) });
    } catch (error) {
      const changed = error instanceof ApiFailure && (error.status === 409 ||
        error.status === 404 && (!applyMetadata || /^(ISSUE_MARKDOWN_NOT_FOUND|ISSUE_TEMPLATE_NOT_FOUND)$/.test(error.code ?? '')));
      setStale(changed);
      setFailure(error instanceof Error ? error : Error('暂时无法预览。'));
    } finally {
      previewLock.current = false;
      setBusy(false);
    }
  }

  return <section className="issue-template-editor" aria-labelledby="issue-template-editor-title">
    <div className="collab-toolbar"><div><h3 id="issue-template-editor-title">{template.value.name}</h3><p className="muted issue-template-path"><code>{template.value.fileName}</code></p></div>
      <div className="collab-actions"><button type="button" disabled={locked} className="button secondary" onClick={() => leave(chooseAgain)}>更换模板</button>
        {blank && <button type="button" disabled={locked} className="text-link" onClick={() => leave(blank)}>返回空白表单</button>}</div></div>
    <form className="collab-form wide" noValidate onSubmit={preview}>
      <FormErrorSummary issues={issue ? [issue] : []} />
      <fieldset className="issue-template-fields" disabled={locked}>
        <label htmlFor={titleId}>模板问题标题<input id={titleId} required maxLength={200} value={title} onChange={event => { setTitle(event.target.value); invalidate(); }} aria-invalid={issue?.id === titleId || undefined} />
          <FieldError id={titleId + '-error'} message={issue?.id === titleId ? issue.message : ''} /></label>
        {template.kind === 'markdown' ? <label htmlFor={id + '-body'}>模板正文<textarea id={id + '-body'} rows={9} value={body} onChange={event => { setBody(event.target.value); invalidate(); }} />
          <FieldError id={id + '-body-error'} message={issue?.id === id + '-body' ? issue.message : ''} /></label> :
          fields.map(field => <TemplateQuestion key={field.id} id={id + '-' + field.id} field={field} value={answers[field.id]} change={value => change(field.id, value)} disabled={locked}
            error={issue?.id === id + '-' + field.id ? issue.message : ''} />)}
      </fieldset>
      {repo.permissions.write && <label className="issue-template-metadata-choice">
        <input type="checkbox" checked={applyMetadata} disabled={locked} onChange={event => { setApplyMetadata(event.target.checked); invalidate(); }} />
        使用模板建议的标签、负责人和关联分支
      </label>}
      <div className="collab-actions"><button type="submit" className="button primary" disabled={locked || stale}>{busy ? '正在生成预览…' : '预览提交内容'}</button></div>
    </form>
    {failure && <p className="inline-error" role="alert">{failure.message} {stale ? '请更换或重新读取模板。' :
      applyMetadata ? '可取消勾选模板建议，再预览标题和正文。' : ''}</p>}
    {checked && <section className="issue-template-preview" aria-labelledby="issue-template-preview-title">
      <h4 id="issue-template-preview-title">提交预览</h4>
      <h5>{checked.preview.title}</h5>
      {checked.preview.body ? <div className="collab-markdown"><AssistantMarkdown>{checked.preview.body}</AssistantMarkdown></div> : <p className="muted">正文为空。</p>}
      {checked.metadataPreview ? <TemplateMetadataSummary metadata={checked.metadataPreview.metadata} /> :
        <p className="muted">本次创建会保存标题和正文。标签、负责人和里程碑可在创建后设置。</p>}
      <button className="button primary" type="button" disabled={locked || stale || !!checked.metadataPreview && !repo.permissions.write} onClick={async () => {
        setSubmitted(true);
        const errorCode = await operation.submit(checked.preview.title, checked.preview.body, emptyMetadata(), checked);
        if (/^(ISSUE_FORMS_CHANGED|ISSUE_MARKDOWN_CHANGED|ISSUE_TEMPLATE_METADATA_CHANGED|ISSUE_MARKDOWN_NOT_FOUND|REPO_ARCHIVED)$/.test(errorCode ?? '')) setStale(true);
      }}>{operation.busy ? '正在创建…' : checked.metadataPreview ? '确认创建并应用模板建议' : '确认创建问题'}</button>
    </section>}
    {submitted && operation.error && !operation.pending && <p role="alert" className="inline-error">{operation.error}</p>}
  </section>;
}

function TemplateMetadataSummary({ metadata }: { metadata: TemplateIssueMetadata }) {
  return <div className="issue-template-metadata-summary">
    <h5>将随问题一起保存</h5>
    <dl>
      <div><dt>标签</dt><dd>{metadata.labels.map(item => item.name).join('、') || '无'}</dd></div>
      <div><dt>负责人</dt><dd>{metadata.assignees.length ? metadata.assignees.map(item => <code key={item.id}>@{item.login}</code>) : '无'}</dd></div>
      <div><dt>关联分支</dt><dd>{metadata.ref ? <><code>{metadata.ref.name}</code><span className="muted">核对时的提交 <code>{metadata.ref.commitSha}</code></span></> : '无'}</dd></div>
    </dl>
    {metadata.ref && <p className="muted">问题关联的是分支。分支后续提交后，仍可查看该分支的最新内容。</p>}
  </div>;
}

function validateAnswer(field: IssueFormField, value: TemplateAnswers[string] | undefined) {
  if (field.type === 'markdown') return '';
  if (field.type === 'input' || field.type === 'textarea') {
    const answer = typeof value === 'string' ? value : '';
    if (field.required && !answer.trim()) return '请填写“' + field.label + '”。';
    if (byteLength(answer) > (field.type === 'input' ? 8192 : 16384)) return '“' + field.label + '”超出长度限制。';
    if (field.type === 'input' && field.isNumber && answer && (!/^-?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(answer) || !Number.isFinite(Number(answer)))) {
      return '“' + field.label + '”需要填写数字。';
    }
    return '';
  }
  const indices = Array.isArray(value) ? value : [];
  if (field.required && !indices.length) return '请完成“' + field.label + '”。';
  if (field.type === 'checkboxes' && field.options.some((option, index) => option.required && !indices.includes(index))) return '请勾选“' + field.label + '”中的必选项。';
  return '';
}

function TemplateQuestion({ id, field, value, change, disabled, error }: {
  id: string;
  field: IssueFormField;
  value: TemplateAnswers[string] | undefined;
  change: (value: TemplateAnswers[string]) => void;
  disabled: boolean;
  error: string;
}) {
  if (field.type === 'markdown') return <div className="collab-markdown issue-template-markdown"><AssistantMarkdown>{field.value}</AssistantMarkdown></div>;
  const title = field.label + (field.required ? '（必填）' : '');
  const notes = field.description && <small className="muted" id={id + '-guide'}>{field.description}</small>;
  const message = <FieldError id={id + '-error'} message={error} />;
  if (field.type === 'input' || field.type === 'textarea') {
    const answer = typeof value === 'string' ? value : '';
    const props = { id, value: answer, placeholder: field.placeholder, required: field.required, 'aria-invalid': !!error || undefined, 'aria-describedby': error ? id + '-error' : field.description ? id + '-guide' : undefined };
    return <div className="issue-template-question">
      <label htmlFor={id}>{title}{notes}{field.type === 'input'
        ? <input {...props} inputMode={field.isNumber ? 'decimal' : undefined} maxLength={8192} onChange={event => change(event.target.value)} />
        : <textarea {...props} rows={4} maxLength={16384} onChange={event => change(event.target.value)} />}</label>
      {field.value && <button type="button" className="text-link" disabled={disabled} onClick={() => change(field.value)}>填入建议内容</button>}{message}
    </div>;
  }
  const selected = Array.isArray(value) ? value : [];
  if (field.type === 'dropdown' && !field.multiple) {
    return <div id={id} tabIndex={-1} className="issue-template-question">
      <strong>{title}</strong>{notes}
      <CompactSelect label={field.label} value={selected[0] === undefined ? '' : String(selected[0])} disabled={disabled} onChange={next => change(next === '' ? [] : [Number(next)])}
        options={[{ value: '', label: '请选择' }, ...field.options.map((option, index) => ({ value: String(index), label: option + (field.defaultIndex === index ? '（建议）' : '') }))]} />
      {message}
    </div>;
  }
  return <fieldset id={id} tabIndex={-1} className="issue-template-question issue-template-options-group">
    <legend>{title}</legend>{notes}
    {field.options.map((option, index) => {
      if (typeof option !== 'string' && option.formVisible === false) return null;
      const label = typeof option === 'string' ? option + (field.type === 'dropdown' && field.defaultIndex === index ? '（建议）' : '') : option.label + (option.required ? '（必选）' : '');
      return <label className="issue-template-check" key={index}>
        <input type="checkbox" checked={selected.includes(index)} onChange={event => change(event.target.checked ? [...selected, index] : selected.filter(item => item !== index))} />
        {label}
      </label>;
    })}
    {message}
  </fieldset>;
}
