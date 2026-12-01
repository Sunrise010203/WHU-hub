import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Edit3 } from 'lucide-react';
import type { Discussion, MeResponse, PullRequest, Repository } from '../shared/contracts';
import { ApiFailure } from './api';
import AssistantMarkdown from './AssistantMarkdown';
import { WorkflowRecovery, useWorkflowLeaveGuard, type useWorkflowWrite, type WorkflowTarget } from './workflow-write';
import { contentDigest, contentFingerprint, contentIdentity, editPayload, isPull, legacyContentRoute, readContent,
  sameReviewVersion, textIssue, unsupportedNativeContent, validateContentReceipt,
  type ContentSnapshot, type DiscussionText } from './discussion-content-client';
import './discussion-content.css';

const errorText = (e: unknown) => e instanceof Error ? e.message : '暂时无法读取编辑版本。';
const fields = ['title', 'body'] as const;
const label = { title: '标题', body: '正文' };
type Choices = Partial<Record<keyof DiscussionText, 'draft' | 'latest'>>;

function canSave(s: ContentSnapshot) {
  return s.route !== 'native-content' || s.value.canEdit;
}
function hasChanges(baseline: ContentSnapshot | undefined, draft: DiscussionText) {
  return !!baseline && fields.some(k => baseline.value.discussion[k] !== draft[k]);
}
function summarize(s: Discussion | PullRequest) {
  if (!isPull(s)) return null;
  return <p className="muted">来源 <code>{s.head} · {s.headSha.slice(0, 12)}</code> → 目标 <code>{s.base} · {s.baseSha.slice(0, 12)}</code></p>;
}

export default function DiscussionContentEditor({ me, repo, item, path, blocked, write, update, children }: {
  me: MeResponse; repo: Repository; item: Discussion | PullRequest; path: string; blocked: boolean;
  write: ReturnType<typeof useWorkflowWrite>; update: (discussion: Discussion | PullRequest) => void; children: ReactNode;
}) {
  const [open, setOpen] = useState(false), [baseline, setBaseline] = useState<ContentSnapshot>();
  const [draft, setDraft] = useState<DiscussionText>({ title: '', body: '' });
  const [latest, setLatest] = useState<ContentSnapshot>(), [choices, setChoices] = useState<Choices>({});
  const [reading, setReading] = useState(false), [confirm, setConfirm] = useState(false), [preview, setPreview] = useState(false);
  const [stale, setStale] = useState(false), [localError, setLocalError] = useState(''), [status, setStatus] = useState('');
  const loader = useRef(false), mounted = useRef(true), title = useRef<HTMLInputElement>(null), start = useRef<HTMLButtonElement>(null);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => {
    if (write.failure instanceof ApiFailure && write.failure.status === 409) setStale(true);
  }, [write.failure]);

  const eligible = me.mode === 'gitea' && !repo.archived && (!isPull(item) || !item.merged) &&
    (isPull(item) ? repo.pullsEnabled !== false : repo.issuesEnabled !== false) &&
    (repo.permissions.write || item.author.id === me.user!.id);
  const dirty = open && hasChanges(baseline, draft);
  const changed = hasChanges(baseline, { title: draft.title.trim(), body: draft.body });
  const busy = reading || write.busy;
  const pending = !!write.pending;
  const conflicts = latest && baseline ? fields.filter(k => draft[k] !== baseline.value.discussion[k] &&
    latest.value.discussion[k] !== baseline.value.discussion[k] && draft[k] !== latest.value.discussion[k]) : [];
  const error = baseline && textIssue(draft.title, draft.body);
  useWorkflowLeaveGuard(dirty, write.busy);

  async function obtain(initial: boolean) {
    if (loader.current || !eligible || blocked || pending) return;
    loader.current = true; setReading(true); setLocalError(''); setStatus(''); setConfirm(false); write.clearError();
    setChoices({}); setLatest(undefined);
    try {
      let snapshot: ContentSnapshot;
      if (!initial && baseline) snapshot = await readContent(path, baseline.route, repo, item);
      else {
        try { snapshot = await readContent(path, 'native-content', repo, item); }
        catch (e) {
          if (!unsupportedNativeContent(e)) throw e;
          snapshot = await readContent(path, legacyContentRoute(item), repo, item);
        }
      }
      if (!mounted.current) return;
      if (!canSave(snapshot)) throw Error('当前账号或版本无法编辑此讨论。');
      if (initial || !baseline) {
        setBaseline(snapshot);
        setDraft({ title: snapshot.value.discussion.title, body: snapshot.value.discussion.body });
        setStale(false);
        requestAnimationFrame(() => title.current?.focus());
      } else setLatest(snapshot);
    } catch (e) { if (mounted.current) setLocalError(errorText(e)); }
    finally { loader.current = false; if (mounted.current) setReading(false); }
  }
  function close() {
    if (dirty && !window.confirm('要放弃尚未保存的标题和正文修改吗？')) return;
    setOpen(false); setBaseline(undefined); setLatest(undefined); setConfirm(false); setPreview(false);
    setStale(false); setChoices({}); setLocalError(''); write.clearError();
    requestAnimationFrame(() => start.current?.focus());
  }
  function useLatest() {
    if (!latest || !baseline || conflicts.some(key => !choices[key])) return;
    const text = (key: keyof DiscussionText) => draft[key] === baseline.value.discussion[key] || choices[key] === 'latest' ?
      latest.value.discussion[key] : draft[key];
    setDraft({ title: text('title'), body: text('body') });
    setBaseline(latest); setLatest(undefined); setConfirm(false); setStale(false); setLocalError('');
    setStatus('已切换到最新编辑版本，请核对并重新确认。');
  }
  async function save() {
    if (!baseline || busy || blocked || stale || pending || !eligible || !canSave(baseline) || !confirm || error || !changed || loader.current) return;
    const payload = { title: draft.title.trim(), body: draft.body };
    loader.current = true; setReading(true); setLocalError(''); setStatus('');
    const before = baseline.value.discussion;
    try {
      const target: WorkflowTarget = { operation: baseline.route, name: (isPull(item) ? 'PR #' : 'Issue #') + item.number,
        number: item.number, reference: await contentFingerprint([payload.title, payload.body]), discussionIdentity: await contentFingerprint(contentIdentity(before)),
        ...(baseline.route === 'native-content' ? { discussionNativeId: baseline.value.nativeId, revision: baseline.value.contentVersion } : {}),
        ...(isPull(before) ? { baseSha: before.baseSha, headSha: before.headSha } : {}) };
      const result = await write.run(path + '/' + baseline.route, editPayload(baseline, payload), target,
        raw => !!validateContentReceipt(raw, baseline, payload, repo), 'PATCH');
      if (!mounted.current) return;
      setConfirm(false);
      if (!result) return;
      const updated = validateContentReceipt(result, baseline, payload, repo).value.discussion;
      setOpen(false); setBaseline(undefined); setPreview(false); setStatus('标题和正文已保存。');
      update(updated);
      requestAnimationFrame(() => start.current?.focus());
    } catch (e) { if (mounted.current) setLocalError(errorText(e)); }
    finally { loader.current = false; if (mounted.current) setReading(false); }
  }
  async function reconcile(target: WorkflowTarget) {
    const route = target.operation;
    if (target.number !== item.number || !contentDigest(target.discussionIdentity) || !contentDigest(target.reference) ||
        route !== 'native-content' && route !== 'content' && route !== 'fork-content') throw Error('缺少原编辑的核对记录。');
    const originalIdentity = await contentFingerprint(contentIdentity(item));
    if (target.discussionIdentity !== originalIdentity) throw Error('当前讨论与原目标身份不一致。');
    const read = await readContent(path, route, repo, item), d = read.value.discussion;
    if (read.route === 'native-content' && (read.value.nativeId !== target.discussionNativeId || read.value.contentVersion < (target.revision ?? 0))) {
      throw Error('原生讨论身份或版本无法核验。');
    }
    const matches = await contentFingerprint([d.title, d.body]) === target.reference;
    update(d);
    return (matches ? '当前标题和正文与上次提交内容一致。' : '当前标题和正文与上次提交内容不同。') +
      (isPull(d) && (d.headSha !== target.headSha || d.baseSha !== target.baseSha) ? ' 此 PR 的提交也已变化。' : '');
  }

  if (!eligible && !pending && !open) return children;
  return <div className="discussion-content-edit">
    {!open && children}
    {!open && eligible && !pending && <div className="discussion-content-actions">
      <button type="button" ref={start} className="text-link" disabled={blocked} onClick={() => { setOpen(true); void obtain(true); }}><Edit3 size={14} aria-hidden="true" />编辑标题和正文</button>
    </div>}
    {open && <section aria-label="编辑讨论内容" className="discussion-editor">
      {reading && !write.busy && <p role="status">正在核对编辑版本…</p>}
      {baseline && <>
        <div className="discussion-content-actions">
          <button type="button" className="button secondary small" disabled={busy || pending} onClick={() => setPreview(!preview)}>{preview ? '继续编辑正文' : '预览正文'}</button>
          {baseline.route !== 'native-content' && <small>此服务在保存前核对版本。同时修改时仍可能相互覆盖。</small>}
        </div>
        {summarize(baseline.value.discussion)}
        <label>修改标题<input type="text" ref={title} value={draft.title} disabled={busy || pending || !!latest} onChange={e => {
          setDraft({ ...draft, title: e.target.value }); setConfirm(false);
        }} /></label>
        {preview ? <div className="collab-markdown discussion-draft-preview" aria-label="正文预览"><AssistantMarkdown>{draft.body || '暂无说明。'}</AssistantMarkdown></div> :
          <label>修改正文<textarea rows={8} value={draft.body} disabled={busy || pending || !!latest} onChange={e => {
            setDraft({ ...draft, body: e.target.value }); setConfirm(false);
          }} /></label>}
        {error && <p className="muted">{error}</p>}
        {stale && !latest && <div className="discussion-conflict">
          <p>编辑版本已变化。请重新读取，当前输入会保留。</p>
          <button type="button" className="button secondary" disabled={busy || blocked || pending} onClick={() => void obtain(false)}>重新读取编辑版本</button>
        </div>}
        {latest && <div className="discussion-conflict">
          <h3>核对最新编辑版本</h3>
          {!sameReviewVersion(baseline.value.discussion, latest.value.discussion) && summarize(latest.value.discussion)}
          {conflicts.map(key => <div key={key} className="discussion-conflict-field">
            <h4>{label[key]}同时有修改</h4>
            <div className="discussion-content-comparison">
              <section><strong>我的改动</strong><pre>{draft[key] || '（空）'}</pre><button type="button" aria-pressed={choices[key] === 'draft'} className="button secondary small"
                onClick={() => setChoices({ ...choices, [key]: 'draft' })}>保留我的{label[key]}</button></section>
              <section><strong>最新内容</strong><pre>{latest.value.discussion[key] || '（空）'}</pre><button type="button" aria-pressed={choices[key] === 'latest'} className="button secondary small"
                onClick={() => setChoices({ ...choices, [key]: 'latest' })}>采用最新{label[key]}</button></section>
            </div>
          </div>)}
          <button type="button" className="button secondary" disabled={busy || conflicts.some(key => !choices[key])} onClick={useLatest}>使用此编辑版本</button>
        </div>}
        {!stale && !pending && <label className="workflow-confirm"><input type="checkbox" checked={confirm}
          disabled={!changed || !!error || busy || blocked || !eligible} onChange={e => setConfirm(e.target.checked)} />我已核对标题和正文</label>}
      </>}
      <div className="collab-actions">
        {baseline && <button type="button" className="button primary" disabled={!confirm || !changed || !!error || stale || busy || blocked || pending || !eligible}
          onClick={() => void save()}>{write.busy ? '正在保存…' : '保存标题和正文'}</button>}
        {!baseline && localError && <button type="button" className="button secondary" disabled={busy || blocked} onClick={() => void obtain(true)}>重新读取编辑入口</button>}
        <button type="button" className="text-link" disabled={busy || pending} onClick={close}>返回已发布内容</button>
      </div>
      {(localError || write.error) && <p role="alert" className="inline-error">{localError || write.error}</p>}
    </section>}
    <WorkflowRecovery write={write} noun="内容编辑" read={reconcile} after={() => {
      if (baseline) setStale(true);
      setConfirm(false);
    }} />
    {status && <p className="muted" role="status">{status}</p>}
  </div>;
}
