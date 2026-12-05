import { Suspense, type ReactNode } from 'react';
import { ArrowUp, ChevronRight, File, Folder, History, Upload } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import type { Repository, TreeResponse } from '../shared/contracts';
import { API, request } from './api';
import RepositoryDownload from './RepositoryDownload';
import { PagePending } from './PagePending';
import { documentKind } from './document-types';
import './light-project-files.css';

type Props = {
  repo: Repository;
  userId: number;
  root: TreeResponse;
  refName: string;
  refKind?: string;
  fixed: boolean;
  folder: string;
  path: string;
  focused?: boolean;
  alternate?: boolean;
  versionControls?: ReactNode;
  children?: ReactNode;
};

export default function LightProjectFiles({ repo, userId, root, refName, refKind, fixed, folder, path, focused = false, alternate = false, versionControls, children }: Props) {
  const base = `/repo/${repo.id}`, commit = root.commitSha;
  const directory = useQuery({
    queryKey: ['tree', userId, String(repo.id), commit, folder],
    enabled: !!commit && !!folder && !focused,
    queryFn: ({ signal }) => request<TreeResponse>(`${API}/repos/${repo.id}/tree?${new URLSearchParams({ ref: commit, path: folder })}`, signal),
  });
  const listing = folder ? directory.data : root;
  const validListing = listing?.commitSha === commit && listing.path === folder;
  const parts = folder.split('/').filter(Boolean);
  const href = (target: Record<string, string>, pin = fixed) => {
    const query = new URLSearchParams({ ...(alternate ? { view: 'documents' } : {}), ...(pin ? { ref: commit, branch: refName, ...(refKind === 'tag' ? { kind: 'tag' } : {}) } : {}) });
    for (const [key, value] of Object.entries(target)) if (value) query.set(key, value);
    return query.size ? `${base}?${query}` : base;
  };
  const versions = new URLSearchParams({ ref: refKind === 'tag' ? commit : refName });
  if (alternate) versions.set('view', 'documents');
  if (path) versions.set('path', path);
  const isDocument = (entry: TreeResponse['entries'][number]) => entry.type === 'file' && !!documentKind(entry.path);
  const isFolder = (entry: TreeResponse['entries'][number]) => entry.type === 'dir' && !/^(?:src|tests?|scripts|node_modules|\.github|\.gitea)$/i.test(entry.name);
  const entries = listing?.entries || [];
  const primary = [...entries.filter(isDocument), ...entries.filter(isFolder)];
  const other = entries.filter(entry => !isDocument(entry) && !isFolder(entry));
  const renderEntries = (entries: typeof primary, label: string) => <ul className="light-files-list" aria-label={label}>
    {entries.map(entry => <li key={entry.path}>
      {entry.type === 'file' || entry.type === 'dir' ? <Link aria-current={entry.type === 'file' && entry.path === path ? 'true' : undefined}
        to={href(entry.type === 'dir' ? { folder: entry.path } : { path: entry.path })}>
        {entry.type === 'dir' ? <Folder size={22} aria-hidden="true" /> : <File size={20} aria-hidden="true" />}
        <span>{entry.name}</span>{entry.type === 'dir' && <ChevronRight size={18} aria-hidden="true" />}
      </Link> : <span className="light-files-special"><File size={17} aria-hidden="true" />{entry.name} <small>{entry.type === 'submodule' ? '子模块' : '链接文件'}</small></span>}
    </li>)}
  </ul>;
  if (focused) return <div className="light-project-files"><Suspense fallback={<PagePending />}>{children}</Suspense></div>;
  const fileListUrl = folder ? href({ folder }) : href({ browse: '1' });
  return <section className="light-project-files" data-reading={path && children ? 'true' : undefined} aria-labelledby="light-project-files-title">
    <div className="light-files-top">
      <div>
        <h2 id="light-project-files-title">项目文件</h2>
        <p>{fixed ? <>固定版本 <code>{commit.slice(0, 8)}</code> · <Link to={href({ path }, false)}>返回当前版本</Link></> : '当前版本'}</p>
      </div>
      <div className="light-files-actions">
        {repo.permissions.write && !repo.archived && !fixed && <Link className="button primary" to={`${base}/upload${alternate ? '?view=documents' : ''}`}><Upload size={16} aria-hidden="true" />上传文件</Link>}
        <Link className="button secondary" to={`${base}/commits?${versions}`}><History size={20} aria-hidden="true" />查看项目版本</Link>
        {commit && <RepositoryDownload repoId={String(repo.id)} commit={commit} />}
      </div>
    </div>
    {versionControls && <details className="document-version-controls"><summary>分支与版本详情</summary>{versionControls}</details>}
    <div className="light-files-layout">
      <div className="light-files-directory">
        <nav className="light-files-folders" aria-label="文件位置">
          <Link to={href({ browse: '1' })}><Folder size={20} aria-hidden="true" />{repo.name}</Link>
          {folder && <Link className="ac-parent-folder" to={parts.length > 1 ? href({ folder: parts.slice(0, -1).join('/') }) : href({ browse: '1' })}><ArrowUp size={18} aria-hidden="true" />上一级</Link>}
          {parts.map((part, index) => <span key={index}><ChevronRight size={14} aria-hidden="true" />{index === parts.length - 1 ? part : <Link to={href({ folder: parts.slice(0, index + 1).join('/') })}>{part}</Link>}</span>)}
        </nav>
        {folder && directory.isPending ? <p className="light-files-notice" role="status">正在读取文件夹…</p>
          : !validListing ? <p className="light-files-notice" role="alert">无法读取这个文件夹。 <Link to={href({})}>回到项目根目录</Link> {directory.error && <button className="text-link" type="button" onClick={() => void directory.refetch()}>重试</button>}</p>
          : !listing.entries.length ? <p className="light-files-notice">这里没有文件。</p>
          : <>
            {!!primary.length && renderEntries(primary, '当前文件夹内容')}
            {!!other.length && <details className="light-other-files" key={`${folder}:${path}`} open={other.some(entry => entry.path === path) || !primary.length || undefined}>
              <summary>其他文件 <span>{other.length}</span></summary>
              {renderEntries(other, '其他文件')}
            </details>}
          </>}
      </div>
      {children && <div className="light-files-preview">
        <Link className="light-files-back text-link" to={fileListUrl}>‹ 返回文件列表</Link>
        <Suspense fallback={<PagePending />}>{children}</Suspense>
      </div>}
    </div>
  </section>;
}
