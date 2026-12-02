import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import type { FileResponse } from '../shared/contracts';
import type { FileBlameResponse } from '../shared/file-blame';
import { API, request } from './api';

export default function FileBlamePanel({ file, repoId, account }: { file: FileResponse; repoId: string; account: string }) {
  const text = file.content ?? '';
  const lines = text || file.utf8Bom ? text.split('\n') : [];
  if (text.endsWith('\n')) lines.pop();
  const result = useQuery({
    queryKey: ['file-blame', account, repoId, file.commitSha, file.path],
    retry: false, gcTime: 0, refetchOnMount: 'always', refetchOnWindowFocus: false, refetchOnReconnect: false,
    queryFn: async ({ signal }) => {
      const query = new URLSearchParams({ commit: file.commitSha, path: file.path });
      const response = await request<FileBlameResponse>(`${API}/repos/${repoId}/file-blame?${query}`, signal, { cache: 'no-store' });
      if (response?.complete !== true || response.commitSha !== file.commitSha || response.path !== file.path ||
          !Array.isArray(response.lines) || response.lines.length !== lines.length ||
          response.lines.some((line, i) => line?.line !== i + 1 || typeof line.commitSha !== 'string' || !/^[a-f0-9]{40}$/.test(line.commitSha))) {
        throw Error('逐行溯源结果与当前文件版本不一致。');
      }
      return response.lines;
    },
  });
  return <section className="file-blame-panel" aria-label="文件逐行溯源">
    {result.isPending || result.isFetching ? <p role="status">正在读取各行对应的提交…</p> :
      result.error ? <div><p role="alert">{result.error.message}</p>
        <button className="button secondary small" type="button" onClick={() => void result.refetch()}>重新读取</button></div> :
      !result.data?.length ? <p role="status">这个版本没有可追溯的文本行。</p> :
      <div className="blame-table-scroll" role="region" aria-label="逐行提交列表" tabIndex={0}>
        <table className="blame-table">
          <thead><tr><th scope="col">行号</th><th scope="col">最后修改提交</th><th scope="col">内容</th></tr></thead>
          <tbody>{result.data.map(({ line, commitSha }) => <tr key={line}>
            <th scope="row">{line}</th><td><Link title={commitSha}
              to={`/repo/${repoId}/commits?${new URLSearchParams({ ref: commitSha, view: 'code', path: file.path })}`}>{commitSha.slice(0, 8)}</Link></td>
            <td><code>{lines[line - 1] || ' '}</code></td>
          </tr>)}</tbody>
        </table>
      </div>}
  </section>;
}
