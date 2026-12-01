import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import type { MeResponse } from '../shared/contracts';
import { API, post } from './api';

export default function VsixHandoff({ me, path, repositoryId }: { me: MeResponse; path: string; repositoryId?: number }) {
  const [copy, setCopy] = useState<'idle' | 'copied' | 'manual'>('idle');
  const handoff = useMutation({ mutationFn: async () => {
    const result = await post<{ uri: string; expiresAt: number }>(API + path, me.csrfToken, repositoryId ? { repositoryId } : {});
    const uri = new URL(result.uri);
    if (uri.protocol !== 'vscode:' || uri.hostname !== 'whuhub-local.whuhub-local-agent' || uri.pathname !== '/workbench' || uri.searchParams.get('origin') !== location.origin) throw new Error('编辑器交接地址无效。');
    return result;
  } });
  return <div className="collab-actions">
    <button className="button secondary" type="button" disabled={handoff.isPending} onClick={() => { setCopy('idle'); handoff.mutate(); }}>准备在 VS Code 中处理</button>
    {repositoryId && me.collaborationFeatures?.vsixSignals && <small>使用交接链接会为当前账号绑定所选作业仓库，用于读取任务状态和对应版本的踩坑库。不改动 Git，不领取或提交任务。</small>}
    {handoff.data && <><a className="button secondary" href={handoff.data.uri} rel="noreferrer">在 VS Code 中打开</a>
      <button className="button secondary" type="button" onClick={async () => {
        try { await navigator.clipboard.writeText(handoff.data.uri); setCopy('copied'); }
        catch { setCopy('manual'); }
      }}>复制交接链接</button>
      {copy === 'manual' && <input aria-label="手动复制交接链接" readOnly value={handoff.data.uri} onFocus={event => event.currentTarget.select()} />}
      <small role="status">{copy === 'copied' ? '已复制，可在扩展中使用「导入珞珈代码工作项」。' : copy === 'manual' ? '浏览器未允许写入剪贴板，请手动复制。链接仅可使用一次，两分钟内有效。' : '链接仅可使用一次，两分钟内有效；请勿转发。'}</small></>}
    {handoff.error && <small className="inline-error" role="alert">{handoff.error.message}</small>}
  </div>;
}
