import { useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Clipboard, Sparkles } from 'lucide-react';
import { Link } from 'react-router-dom';
import { pagesLimits, type PagesStatus } from '../shared/campus';
import type { MeResponse, RepoPage } from '../shared/contracts';
import { pagesAgentApi, type PagesAgentTarget } from '../shared/pages-agent';
import { API, request } from './api';
import clientScript from '../scripts/pages-agent-deploy.ps1?raw';
import './campus.css';

function deploymentPrompt(origin: string, target: PagesAgentTarget) {
  return `请使用本地工具，把我当前工作区的静态网页发布到 WHU-hub Pages。目标项目 ID ${target.repositoryId}。我同意将此次静态网页公开到互联网。${target.activeId ? '我同意替换当前公开版本。' : '不允许覆盖已有发布。'}${target.sourceEnabled ? '我同意本次发布成功后暂停分支自动部署。' : '不允许暂停分支自动部署。'}只对此项目操作，不改变仓库或可见性。

1. 在本地构建或静态导出并预览产物。入口必须是 index.html，资源使用相对路径。没有静态导出或必须依赖后端时停止，不上传源码代替。
2. 单文件可上传 HTML，多文件只打包静态产物为 ZIP。不上传整个仓库、密钥、个人信息或未获授权内容。最多 ${pagesLimits.files} 个文件、单文件 ${pagesLimits.fileMiB} MiB、合计 ${pagesLimits.siteMiB} MiB。
3. 核验目标官网为 ${origin}。检查下方官网附带的 PowerShell 脚本，用系统 PowerShell 将它作为脚本块执行。不要下载额外工具、更改脚本执行策略、操控浏览器、读取浏览器 Cookie 或输出令牌。将 SCRIPT_BODY 换成下方脚本原文、YOUR_FILE 换成产物路径，不改其他参数：

& { SCRIPT_BODY } -Portal '${origin}' -RepositoryId ${target.repositoryId} -Artifact 'YOUR_FILE' -ExpectedActiveId '${target.activeId ?? 'none'}' -ExpectedSourceRevision '${target.sourceRevision ?? 'none'}'${target.activeId ? ' -AllowReplace' : ''}${target.sourceEnabled ? ' -AllowPause' : ''}

4. 如果脚本输出 PAIR，把官网链接和连接码告诉我，保持同一个本地进程运行，由我在网页配对。已经登录不用重输密码；未登录先登录。配对后让同一进程继续，不要求我重新发送提示词。已有连接时直接部署。
5. 只以脚本输出的本次 published 回执为成功，给我验证后的链接和部署 ID。如果失败，说明卡在哪一步，不自动重试结果不明的发布，也不用旧链接冒充成功。

脚本（凭据只由本地进程处理）：
\`\`\`powershell
${clientScript.trim()}
\`\`\``;
}

export default function PagesAgentDeploy({ me }: { me: MeResponse }) {
  const promptField = useRef<HTMLTextAreaElement>(null);
  const [message, setMessage] = useState('');
  const [page, setPage] = useState(1), [id, setId] = useState(''), [consent, setConsent] = useState('');
  const status = useQuery({ queryKey: ['pages-status', me.user!.id], queryFn: ({ signal }) => request<PagesStatus>(API + '/sites/status', signal) });
  const enabled = status.data?.agentDeploy === true && !status.data.maintenance;
  const repos = useQuery({ queryKey: ['campus-picker-repos', me.user!.id, page], enabled,
    queryFn: ({ signal }) => request<RepoPage>(`${API}/repos?scope=mine&page=${page}&limit=20`, signal) });
  const target = useQuery({ queryKey: ['pages-agent-target', me.user!.id, id], enabled: !!id && enabled, retry: false,
    queryFn: ({ signal }) => request<PagesAgentTarget>(`${pagesAgentApi}/targets/${id}`, signal) });
  const state = target.data, approval = state ? JSON.stringify([state.repositoryId, state.activeId, state.sourceRevision, state.sourceEnabled]) : '';
  const requiresSideEffect = !!(state?.activeId || state?.sourceEnabled);
  const prompt = enabled && state && !target.isFetching && !target.error && (!requiresSideEffect || consent === approval) ? deploymentPrompt(window.location.origin, state) : '';

  function selectProject(value: string) { setId(value); setConsent(''); setMessage(''); }
  async function copyPrompt() {
    try {
      await navigator.clipboard.writeText(prompt);
      setMessage('已复制，可以粘贴到 AI Agent。');
    } catch {
      promptField.current?.focus();
      promptField.current?.select();
      setMessage('无法自动复制，请手动复制提示词。');
    }
  }

  return <div className="campus-page">
    <header className="page-heading">
      <div><span className="campus-kicker"><Sparkles size={16} />静态网站 · Pages</span><h1>AI 一键部署</h1><p>让 AI Agent 准备静态文件并发布到 WHU-hub。</p></div>
      <Link className="button secondary" to="/sites"><ArrowLeft size={16} />返回静态网站</Link>
    </header>
    <section className="campus-panel" aria-labelledby="pages-agent-prompt-title">
      <h2 id="pages-agent-prompt-title">把这段提示词发给 AI Agent</h2>
      <p>把指令发给能读取本地项目、运行 PowerShell 的 AI Agent。不用装 CLI，Agent 不操作浏览器。首次使用由你在官网连接账号。</p>
      {status.isPending && <p role="status">正在检查 AI 部署配置…</p>}
      {status.error && <p role="alert" className="inline-error">{status.error.message}</p>}
      {status.data && !enabled && <p className="campus-notice">当前服务尚未开放 AI 直传。你仍可从项目 Pages 设置发布。</p>}
      {enabled && <>
        <label className="campus-field">发布到项目<select value={id} onChange={event => selectProject(event.target.value)}>
          <option value="">选择你管理的项目</option>{repos.data?.items.filter(repo => repo.permissions.admin && repo.visibility === 'campus' && !repo.archived).map(repo => <option value={repo.id} key={repo.id}>{repo.owner}/{repo.name}</option>)}
        </select></label>
        <div className="campus-actions"><button type="button" className="text-link" disabled={page === 1} onClick={() => { setPage(page - 1); selectProject(''); }}>上一页</button><span>第 {page} 页</span><button type="button" className="text-link" disabled={!repos.data || page * 20 >= repos.data.total} onClick={() => { setPage(page + 1); selectProject(''); }}>下一页</button></div>
        {id && target.isFetching && <p role="status">正在核验项目和上线版本…</p>}
        {(repos.error || target.error) && <p role="alert" className="inline-error">{(repos.error || target.error)?.message}</p>}
        {requiresSideEffect && <label className="campus-check"><input type="checkbox" checked={consent === approval} onChange={event => setConsent(event.target.checked ? approval : '')} />允许本次 AI 发布{state?.activeId && '替换当前公开版本'}{state?.activeId && state?.sourceEnabled && '，并'}{state?.sourceEnabled && '在成功后暂停分支自动部署'}。</label>}
      </>}
      <div className="campus-actions">
        <button type="button" className="button primary" disabled={!prompt} onClick={copyPrompt}><Clipboard size={16} />复制 AI 部署指令</button>
        {enabled && state && !target.isFetching && !target.error && me.collaborationFeatures?.vsixWorkbench && <button type="button" className="button secondary" onClick={() => void navigator.clipboard.writeText(`${window.location.origin}/repo/${state.repositoryId}`).then(() => setMessage('已复制项目地址。可在 VS Code 运行「珞珈代码：发布到珞珈 Pages」。'), () => setMessage('无法复制，请从项目页手动复制地址。'))}>复制 VS Code 发布目标</button>}
        <span role="status">{message}</span>
      </div>
      {prompt && <label className="campus-field">部署提示词<textarea ref={promptField} value={prompt} readOnly rows={10} /></label>}
      <p className="campus-notice">复制本身不会发布。把指令发送给 AI 即表示同意把当前工作区的静态产物发布到互联网。任何拿到链接的人都可以访问。</p>
    </section>
  </div>;
}
