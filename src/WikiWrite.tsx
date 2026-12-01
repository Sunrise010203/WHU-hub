import { useState, type FormEvent } from 'react';
import type { WikiDeletion, WikiIndex, WikiPageSnapshot } from '../shared/wiki';
import type { WikiHistoricalBody, WikiRestoreResult } from '../shared/wiki-history-body';
import { API, ApiFailure, request } from './api';
import { useWorkflowLeaveGuard, useWorkflowWrite, type WorkflowTarget } from './workflow-write';

type Writer = ReturnType<typeof useWorkflowWrite>;
export type WikiChange = { label: string; page: string; deleted?: true };
type WikiChangeProps = { write: Writer; path: string; onSuccess: (change: WikiChange) => void; close: () => void };
const sha = (value: unknown): value is string => typeof value === 'string' && /^[a-f\d]{40}$/.test(value);
const revision = (value: unknown): value is string => typeof value === 'string' && /^[a-f\d]{64}$/.test(value);
const fixed = (expectedRevision: string) => ({ expectedRevision, confirm: true, nonAtomic: true });
const byteLength = (value: string) => new TextEncoder().encode(value).length;

export async function observeWikiChange(indexPath: string, target: WorkflowTarget) {
  if (!target.name) throw Error('缺少原页面名，请在 Wiki 中核对上一次操作。');
  const index = await request<WikiIndex>(API + indexPath, undefined, { cache: 'no-store' });
  if (!index?.available || !index.complete) throw Error('暂时无法取得完整目录，请稍后重新核对。');
  const item = index.pages.find(page => page.name === target.name);
  if (!item) return `当前完整目录中没有「${target.name}」。请结合页面历史判断上次操作。`;
  const current = await request<WikiPageSnapshot>(`${API + indexPath}/${encodeURIComponent(item.name)}`, undefined, { cache: 'no-store' });
  if (current?.page?.name !== item.name || !sha(current.page.commitSha)) throw Error('暂时无法核对当前页面。');
  return `「${current.page.title}」当前提交为 ${current.page.commitSha}。请打开原页面核对正文和历史。`;
}

type WikiEditorProps = WikiChangeProps & (
  { current: WikiPageSnapshot; index?: never; refresh: () => Promise<WikiPageSnapshot | undefined> }
  | { index: WikiIndex; current?: never; refresh: () => Promise<WikiIndex | undefined> }
);

export function WikiEditor({ write, path, current, index, onSuccess, close, refresh }: WikiEditorProps) {
  const initializing = !!index && !index.available;
  const [baseline] = useState(() => ({ name: current?.page.name ?? (initializing ? 'Home' : ''), body: current?.page.body ?? '', revision: (current ?? index).revision }));
  const [name, setName] = useState(baseline.name);
  const [body, setBody] = useState(baseline.body);
  const [confirmed, setConfirmed] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState('');
  const [reviewedRevision, setReviewedRevision] = useState(baseline.revision);
  const [referenceBody, setReferenceBody] = useState(baseline.body);
  const [attemptRevision, setAttemptRevision] = useState('');
  const bytes = byteLength(body);
  const validName = !!current || /^\p{L}[\p{L}\p{M}\p{N}]*$/u.test(name) && name === name.normalize('NFC') && byteLength(name) <= 200;
  const stale = reviewedRevision !== (current ?? index).revision;
  const dirty = name !== baseline.name || body !== baseline.body;
  const blocked = write.busy || refreshing || !!write.pending;
  const conflict = attemptRevision === reviewedRevision && write.failure instanceof ApiFailure && write.failure.code === 'WIKI_CHANGED';
  const canSubmit = !blocked && !stale && !conflict && confirmed && validName && bytes > 0 && bytes <= 32768 && (!current || body !== referenceBody);
  useWorkflowLeaveGuard(dirty && !write.busy, false);

  async function reviewNewVersion() {
    setRefreshing(true); setConfirmed(false); setRefreshError('');
    try {
      const latest = await refresh();
      if (!latest || !revision(latest.revision)) throw Error();
      if (current && 'page' in latest && latest.page.name === name) setReferenceBody(latest.page.body);
      else if (current || !('available' in latest) || latest.available !== index?.available) throw Error();
      setReviewedRevision(latest.revision);
      setAttemptRevision('');
      write.clearError();
    } catch { setRefreshError('暂时无法刷新当前版本。请保留草稿，重新读取后核对。'); }
    finally { setRefreshing(false); }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!canSubmit) return;
    setAttemptRevision(reviewedRevision);
    const target = { operation: current ? 'wiki-edit' : 'wiki-create', name, baseSha: current?.page.commitSha };
    const input = { ...fixed(reviewedRevision), body, ...(!current ? { name, ...(initializing ? { confirmUnavailable: true } : {}) } : {}) };
    const result = await write.run<WikiPageSnapshot>(path, input, target, value =>
      value?.page?.name === name && value.page.body === body && sha(value.page.commitSha) && revision(value.revision) && value.nonAtomic === true);
    setConfirmed(false);
    if (result) { onSuccess({ label: current ? '已保存新版。' : '已创建页面。', page: name }); close(); }
  }

  return <form className="collab-form wiki-editor" onSubmit={event => void submit(event)}>
    <h3>{current ? '编辑页面' : '新建 Wiki 页面'}</h3>
    {!current && <label>页面名称<input required value={name} disabled={blocked || initializing} onChange={event => { setName(event.target.value); setConfirmed(false); }} /><small>字母开头，可含字母或数字。部分环境仅支持英文名称。</small></label>}
    {initializing && <p className="muted">当前目录不可用，只能尝试创建首页 Home。</p>}
    <label>Markdown 正文<textarea rows={12} required value={body} disabled={blocked} onChange={event => { setBody(event.target.value); setConfirmed(false); }} /><small>{bytes} / 32768 字节</small></label>
    {referenceBody !== baseline.body && <section className="wiki-reference" aria-label="重新读取的正文"><strong>重新读取的正文</strong><pre>{referenceBody}</pre></section>}
    {(stale || conflict) && <div className="collab-notice">版本已变化，草稿已保留。 <button type="button" className="text-link" disabled={blocked} onClick={() => void reviewNewVersion()}>重新读取并核对版本</button></div>}
    {refreshError && <p role="alert" className="inline-error">{refreshError}</p>}
    <label className="collab-checkbox"><input type="checkbox" checked={confirmed} disabled={blocked || stale || conflict} onChange={event => setConfirmed(event.target.checked)} />{initializing ? '我确认尝试创建首页 Home。' : current ? '我确认保存这份正文为新版。' : '我确认创建此页面。'}</label>
    <div className="collab-actions"><button className="button primary" disabled={!canSubmit}>{current ? '保存新版' : '创建页面'}</button>
      <button type="button" className="button secondary" disabled={write.busy || refreshing} onClick={close}>取消</button></div>
  </form>;
}

type WikiConfirmProps = WikiChangeProps & ({ operation: 'delete'; page: WikiPageSnapshot } | { operation: 'restore'; page: WikiHistoricalBody });

export function WikiConfirm(props: WikiConfirmProps) {
  const { operation, write, path, page, onSuccess, close } = props;
  const [confirmed, setConfirmed] = useState(false);
  const blocked = write.busy || !!write.pending;
  const restore = operation === 'restore';
  const name = restore ? page.name : page.page.name;
  const expected = page.revision;
  const selectedCommit = restore ? page.commitSha : undefined;
  const label = restore ? '恢复为新版' : '删除当前页';
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!confirmed || blocked) return;
    const body = { ...fixed(expected), confirmHistoryRetained: true as const };
    const target = { operation: `wiki-${operation}`, name, ...(restore ? { headSha: selectedCommit } : { baseSha: page.page.commitSha }) };
    const result = restore
      ? await write.run<WikiRestoreResult>(path, { ...body, commitSha: selectedCommit }, target, value => value?.name === name && value.restoredFrom === selectedCommit && value.baseSha === page.wikiHeadSha && sha(value.commitSha) && value.historyRetained === true)
      : await write.run<WikiDeletion>(path, body, target, value => value?.name === name && value.deleted === true && value.historyRetained === true);
    setConfirmed(false);
    if (result) { onSuccess({ label: restore ? '已将历史正文恢复为新版。' : '已删除当前页，提交历史已保留。', page: name, ...(!restore ? { deleted: true } : {}) }); close(); }
  }
  return <form className="collab-form wiki-editor" onSubmit={event => void submit(event)}>
    <label className="collab-checkbox"><input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} disabled={blocked} />
      {restore ? '我确认把选中的历史正文保存为新版，并保留已有历史。' : '我确认删除当前页，保留已有提交历史。'}</label>
    <div className="collab-actions"><button className="button primary" disabled={blocked || !confirmed}>{label}</button><button className="button secondary" type="button" disabled={write.busy} onClick={close}>取消</button></div>
  </form>;
}
