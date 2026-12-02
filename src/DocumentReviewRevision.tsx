import { lazy, Suspense, useState } from 'react';
import { Link } from 'react-router-dom';
import type { MeResponse, PullRequest, Repository, WebChangeResult } from '../shared/contracts';
import { MAX_OFFICE_EDIT_BYTES, type DocumentReviewRevisionContext, type WebChangeReconcileResult } from '../shared/version-lifecycle';
import { API, post, request } from './api';
import { encodeDocument, shaPattern } from './document-version-operation';
import { useWorkflowLeaveGuard, useWorkflowWrite, WorkflowRecovery, type WorkflowTarget } from './workflow-write';

const OfficeEditor = lazy(() => import('./OfficeDemoEditor'));
const operation = 'document-review-revision';

export default function DocumentReviewRevision({ me, repo, pr, canStart, refresh }: {
  me: MeResponse; repo: Repository; pr: PullRequest; canStart: boolean; refresh: () => void;
}) {
  const prefix = `${API}/repos/${repo.id}`;
  const review = `${prefix}/pulls/${pr.number}`;
  const endpoint = review + '/document-revision';
  const write = useWorkflowWrite(me, repo.id, `${operation}:${pr.number}`, '重新送审');
  const [context, setContext] = useState<DocumentReviewRevisionContext>();
  const [path, setPath] = useState('');
  const [loading, setLoading] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState('');
  const [receipt, setReceipt] = useState<{ old: string; head: string; path: string }>();
  useWorkflowLeaveGuard(dirty, write.busy);

  async function open() {
    setLoading(true);
    setError('');
    write.clearError();
    try {
      const data = await request<DocumentReviewRevisionContext>(endpoint + '?' + new URLSearchParams({ head: pr.headSha }));
      if (data.number !== pr.number || data.head !== pr.head || data.headSha !== pr.headSha || data.baseSha !== pr.baseSha ||
          !Array.isArray(data.paths) || data.paths.length < 1 || data.paths.length > 8 ||
          data.paths.some(item => typeof item !== 'string' || !/\.(docx|pptx)$/i.test(item))) {
        throw Error('审核版本已变化，请先刷新审核进度。');
      }
      setContext(data);
      if (data.paths.length === 1) setPath(data.paths[0]);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : '暂时无法打开修订。');
    } finally {
      setLoading(false);
    }
  }

  function resetEditor() {
    setContext(undefined);
    setPath('');
    setDirty(false);
  }

  function close() {
    if (dirty && !window.confirm('放弃本次未保存的文字修改？')) return;
    resetEditor();
    write.clearError();
  }

  async function save(blob: Blob) {
    if (!context || !path || !canStart || pr.headSha !== context.headSha || pr.baseSha !== context.baseSha) {
      throw Error('审核状态或文件版本已变化。本页仍保留这次修改。');
    }
    if (write.pending) throw Error('请先核对上一次送审结果。本页仍保留这次修改。');
    if (!blob.size || blob.size > MAX_OFFICE_EDIT_BYTES) throw Error('请将文档缩小到 8 MiB 以内。');
    const { blobSha, contentBase64 } = await encodeDocument(new File([blob], path.split('/').at(-1)!));
    const result = await write.run<WebChangeResult>(endpoint.slice(API.length), {
      path, headSha: context.headSha, baseSha: context.baseSha, contentBase64, confirm: true,
    }, {
      operation, number: pr.number, name: path, headBranch: context.head, headSha: context.headSha, blobSha,
    }, value => value.branch === context.head && value.baseSha === context.headSha &&
      shaPattern.test(value.commitSha) && value.commitSha !== context.headSha &&
      value.files.length === 1 && value.files[0].path === path && value.files[0].operation === 'update');
    if (!result) return;
    setReceipt({ old: context.headSha, head: result.commitSha, path });
    resetEditor();
    refresh();
  }

  async function reconcile(target: WorkflowTarget) {
    const { name, headBranch, headSha, blobSha } = target;
    if (target.operation !== operation || target.number !== pr.number || headBranch !== pr.head ||
        !name || !headSha || !blobSha || !shaPattern.test(headSha) || !shaPattern.test(blobSha)) {
      throw Error('无法识别原送审目标，请在原审核中核对。');
    }
    const result = await post<WebChangeReconcileResult>(`${prefix}/changes/reconcile`, me.csrfToken, {
      branch: headBranch, baseSha: headSha, files: [{ operation: 'update', path: name, blobSha }],
    });
    const current = await request<PullRequest>(review);
    if (result.state !== 'confirmed' || result.branch !== headBranch || result.baseSha !== headSha ||
        !shaPattern.test(result.commitSha) || current.number !== pr.number ||
        current.headRepoId !== repo.id || current.baseRepoId !== repo.id || current.head !== headBranch ||
        current.headSha !== result.commitSha) throw Error('当前还无法确认本次保存，请先核对原审核的文件与提交。');
    setReceipt({ old: headSha, head: result.commitSha, path: name });
    return `已确认新版 ${result.commitSha.slice(0, 8)} 进入审核 #${pr.number}。`;
  }

  const snapshot = (commit: string, file: string) =>
    `/repo/${repo.id}?${new URLSearchParams({ ref: commit, path: file, view: 'documents' })}`;
  if (!canStart && !context && !write.pending && !receipt && !error) return null;

  return <section className="review-next" aria-label="在线修订并重新送审">
    <WorkflowRecovery write={write} read={reconcile} noun="重新送审" after={() => { resetEditor(); refresh(); }} />
    {receipt && <div role="status">
      <strong>新版已提交到审核 #{pr.number}</strong>
      <div className="collab-actions">
        <Link className="text-link" to={snapshot(receipt.head, receipt.path)}>查看新版 <code>{receipt.head.slice(0, 8)}</code></Link>
        <Link className="text-link" to={snapshot(receipt.old, receipt.path)}>查看上次送审版本 <code>{receipt.old.slice(0, 8)}</code></Link>
      </div>
    </div>}
    {!context && canStart && !write.pending &&
      <button type="button" className="button primary" disabled={loading} onClick={() => void open()}>
        {loading ? '正在读取送审文件…' : '在线修订并重新送审'}
      </button>}
    {error && <p className="inline-error" role="alert">{error}</p>}
    {context && <>
      <strong>{path || '选择要修订的文件'}</strong>
      <p>保存后将新版送回审核 #{pr.number}。文件的当前版本会在新版合入后更新。</p>
      {!path && <div className="collab-actions">
        {context.paths.map(file => <button type="button" key={file} className="button secondary" onClick={() => setPath(file)}>{file}</button>)}
        <button type="button" className="text-link" onClick={close}>取消编辑</button>
      </div>}
      {path && <Suspense fallback={<p role="status">正在加载网页编辑器…</p>}>
        <OfficeEditor title={path} source={prefix + '/office-source?' + new URLSearchParams({ commit: context.headSha, path })}
          kind={/\.docx$/i.test(path) ? 'word' : 'slides'} onSave={result => save(result.original)} onClose={close}
          setDirty={setDirty} actionLabel="保存并重新送审" />
      </Suspense>}
    </>}
    {write.error && <p className="inline-error" role="alert">{write.error}</p>}
  </section>;
}
