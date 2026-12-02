import { lazy, Suspense, useEffect, useMemo, useRef } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import type { FileResponse, Repository, TreeResponse } from '../shared/contracts';
import { API, ApiFailure, request } from './api';
import { lineDiff } from './web-upload-data';
import { documentPdfPreview, downloadOnlyDocument } from './document-types';

const safeSha = /^[a-f\d]{40}$/i;
const maxText = 48 * 1024, maxLines = 1200;
const comparable = (file: FileResponse) => !downloadOnlyDocument(file.path) && !file.binary && !file.truncated && file.content !== null && file.size <= maxText && file.content.length <= maxText && file.content.split('\n', maxLines + 1).length <= maxLines;
const OfficeVersionComparison = lazy(() => import('./OfficeVersionComparison'));

export default function DocumentVersionComparison({ repo, userId, first, target, back }: { repo: Repository; userId: number; first: FileResponse; target: string; back: string }) {
  const current = target === 'current';
  const repoId = String(repo.id);
  const head = useQuery({
    queryKey: ['tree', userId, repoId, repo.defaultBranch, ''], enabled: current,
    queryFn: ({ signal }) => request<TreeResponse>(`${API}/repos/${repoId}/tree?${new URLSearchParams({ ref: repo.defaultBranch, path: '' })}`, signal),
  });
  const sha = current ? head.data?.commitSha || '' : target;
  const second = useQuery({
    queryKey: ['file', userId, repoId, sha, first.path],
    enabled: safeSha.test(sha),
    queryFn: ({ signal }) => request<FileResponse>(`${API}/repos/${repoId}/file?${new URLSearchParams({ commit: sha, path: first.path })}`, signal),
  });
  const other = second.data?.commitSha === sha && second.data.path === first.path ? second.data : undefined;
  const diff = useMemo(() => other && comparable(first) && comparable(other) ? lineDiff(first.content!, other.content!) : null, [first, other]);
  const labels = ['第一个版本', current ? '当前版本' : '第二个版本'];
  const officeKind = /\.docx$/i.test(first.path) ? 'word' : /\.pptx$/i.test(first.path) ? 'slides' : undefined;
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus({ preventScroll: true }); }, [first.commitSha, target]);
  return <section className="document-comparison" aria-labelledby="document-comparison-title">
    <header><div><h3 ref={heading} tabIndex={-1} id="document-comparison-title">版本对比</h3><p>{first.path}</p></div><Link className="button secondary" to={back}>退出对比</Link></header>
    {(current && head.isPending) || (safeSha.test(sha) && second.isPending) ? <p role="status">正在读取另一份文件…</p>
      : head.error || second.error ? <div role="alert">
        <p>{second.error instanceof ApiFailure && second.error.status === 404 ? '另一版本没有这个路径的文件，或当前账号无法读取。' : '暂时无法读取另一版本。'}</p>
        <button className="button secondary" type="button" onClick={() => void (head.error ? head.refetch() : second.refetch())}>重试</button>
      </div> : !other ? <p role="alert">无法确认要比较的版本，请从项目版本中重新选择。</p>
        : <>
          <div className="document-comparison-panes">
            {[first, other].map((file, index) => {
              const pdf = documentPdfPreview(repoId, file);
              return <section key={index} aria-label={labels[index]}>
                <h4>{labels[index]} <span title={file.commitSha}>{file.commitSha.slice(0, 8)}</span></h4>
                <div className="document-comparison-file-actions">
                  {pdf && <a className="text-link" href={pdf} target="_blank" rel="noopener noreferrer">在新标签页预览{labels[index]} PDF</a>}
                  <a className="text-link" href={file.downloadUrl} download>下载{labels[index]}原件</a>
                </div>
                {diff && <pre tabIndex={0} aria-label={labels[index] + '文本'}>{diff.filter(line => line.kind !== (index === 0 ? 'added' : 'removed')).map((line, key) =>
                  <span key={key} className={line.kind} aria-label={line.kind === 'same' ? undefined : '此版本独有：' + line.text + (line.noNewline ? '（末尾无换行）' : '')}>
                    {line.kind !== 'same' && <b aria-hidden="true">● </b>}{line.text}{line.kind !== 'same' && line.noNewline && <small>（末尾无换行）</small>}
                  </span>)}</pre>}
              </section>;
            })}
          </div>
          {officeKind ? <Suspense fallback={<p role="status">正在打开文字对比…</p>}>
            <OfficeVersionComparison repoId={repo.id} userId={userId} path={first.path} before={first.commitSha}
              after={other.commitSha} kind={officeKind} firstLabel={labels[0]} secondLabel={labels[1]} />
          </Suspense> : <p className="document-comparison-note">{diff ? first.content === other.content ? '两份文件的文本相同。' : '标记的行只出现在这一版。' : documentPdfPreview(repoId, first) && documentPdfPreview(repoId, other) ? '分别打开两版 PDF 阅读，或下载原件比较。' : '这类文件或较长文本暂不支持在线逐行对比，请下载两个版本后使用本地软件比较。'}</p>}
        </>}
  </section>;
}
