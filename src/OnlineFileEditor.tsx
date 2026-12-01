import { useId, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { FileResponse, WebChangeResult } from '../shared/contracts';
import { WEB_FILE_BYTES } from '../shared/web-edit';
import { API, ApiFailure, post } from './api';
import './online-file-editor.css';

export interface FileEditTarget {
  repoId: number;
  branch: string;
  csrfToken: string;
  onSaved(result: WebChangeResult): void;
}

export default function OnlineFileEditor({ file, target, onCancel }: { file: FileResponse; target: FileEditTarget; onCancel(): void }) {
  const client = useQueryClient();
  const contentId = useId();
  const original = file.content ?? '';
  const draftStartingText = original.replace(/\r\n/g, '\n');
  const [text, setText] = useState(draftStartingText);
  const [message, setMessage] = useState(`Update ${file.name}`.slice(0, 500));
  const [draftBranch] = useState(() => `web/edit-${crypto.randomUUID().slice(0, 8)}`);
  const useCrlf = original.includes('\r\n') && !/(?<!\r)\n/.test(original);
  const content = (file.utf8Bom ? '\ufeff' : '') + (useCrlf ? text.replace(/\n/g, '\r\n') : text);
  const save = useMutation({
    mutationFn: async (review: boolean) => {
      const branch = review ? draftBranch : target.branch;
      const result = await post<WebChangeResult>(`${API}/repos/${target.repoId}/changes${review ? '' : '/branch'}`, target.csrfToken, {
        baseBranch: target.branch, baseSha: file.commitSha, message: message.trim(),
        files: [{ operation: 'update', path: file.path, content }],
        ...(review ? { newBranch: branch } : { confirm: true }),
      });
      if (result.branch !== branch || result.baseSha !== file.commitSha || !/^[a-f0-9]{40}$/.test(result.commitSha)) {
        throw new Error('提交结果待核对，请查看分支历史。草稿仍在编辑器内。');
      }
      return result;
    },
    onSuccess: result => {
      for (const key of ['repo', 'tree', 'file', 'collaboration', 'repository-refs']) {
        void client.invalidateQueries({ queryKey: [key] });
      }
      target.onSaved(result);
    },
  });
  const size = new TextEncoder().encode(content).length;
  const valid = text !== draftStartingText && size <= WEB_FILE_BYTES && !text.includes('\0') &&
    !!message.trim() && !/[\x00-\x1f\x7f]/.test(message);
  const code = save.error instanceof ApiFailure ? save.error.code : undefined;
  const uncertain = !!save.error && (!(save.error instanceof ApiFailure) || /UNKNOWN|UNCERTAIN/.test(code ?? ''));
  const stale = code === 'STALE_BASE' || code === 'STALE_DRAFT';
  return <form className="collab-form online-file-editor" aria-label="在线代码编辑" onSubmit={event => {
    event.preventDefault();
    if (valid && !save.isPending && !stale && !uncertain) save.mutate(false);
  }}>
    <p>目标分支 <code>{target.branch}</code> · 基线 <code>{file.commitSha.slice(0, 12)}</code></p>
    <label htmlFor={contentId}>文件内容</label>
    <textarea id={contentId} autoFocus rows={16} spellCheck={false} value={text} disabled={save.isPending} onChange={event => setText(event.target.value)} />
    <small>{size.toLocaleString()} / {WEB_FILE_BYTES.toLocaleString()} 字节</small>
    <label>提交说明<input required maxLength={500} value={message} disabled={save.isPending} onChange={event => setMessage(event.target.value)} /></label>
    {save.error && <p className="inline-error" role="alert">{save.error.message}{stale && ' 草稿已保留，请在新标签页打开目标分支并核对版本。'}</p>}
    {code === 'PUBLICATION_LOCKED' && <Link to={`/repo/${target.repoId}/publish-review`}>查看发布审核与私有候选要求</Link>}
    <div className="repo-heading-actions">
      <button className="button primary" disabled={!valid || save.isPending || stale || uncertain}>{save.isPending ? '正在提交…' : '保存并提交'}</button>
      {code === 'GIT_WRITE_REJECTED' && <button type="button" className="button secondary" disabled={!valid || save.isPending} onClick={() => save.mutate(true)}>保存到独立分支</button>}
      <button type="button" className="button secondary" disabled={save.isPending} onClick={() => { if (text === draftStartingText || window.confirm('关闭编辑器会丢弃本次修改，确认关闭？')) onCancel(); }}>取消编辑</button>
    </div>
  </form>;
}
