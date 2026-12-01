import { useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Clipboard, Sparkles } from 'lucide-react';
import { Link } from 'react-router-dom';
import { pagesLimits, type PagesStatus } from '../shared/campus';
import type { MeResponse, RepoPage } from '../shared/contracts';
import { isPagesAgentProjectName, pagesAgentApi, type PagesAgentTarget } from '../shared/pages-agent';
import { API, request } from './api';
import clientScript from '../scripts/pages-agent-deploy.ps1?raw';
import './campus.css';

const localProject = 'local';
type RepositorySource = { commitSha: string; defaultBranch: string; branches: string[]; directories: string[]; guidance?: string };

function promptInstructions(origin: string, args: string, local: boolean) {
  return `核验目标官网为 ${origin}。检查下方官网附带的 PowerShell 脚本，用系统 PowerShell 将它作为脚本块执行。不要下载额外工具、更改脚本执行策略、操控浏览器、读取浏览器 Cookie 或输出令牌。将 SCRIPT_BODY 换成下方脚本原文${local ? '，将 YOUR_FILE 换成产物绝对路径并正确引用' : ''}，不改其他参数：

& { SCRIPT_BODY } -Portal '${origin}' ${args}

如果脚本输出 PAIR，把官网链接和连接码告诉我，保持同一个进程运行，由我在网页核对并配对。已经登录不用重输密码；未登录先登录。配对后让同一进程继续，不要求我重新发送提示词。
只以脚本输出的本次 published 回执为成功，给我验证后的${local ? '项目链接（repositoryUrl）、公开网页链接（url）' : '公开网页链接（url）'}和部署 ID。失败时说明卡在哪一步，不自动重试结果不明的发布，也不用旧链接冒充成功。${local ? '如果项目已经创建，后续核对或重试只使用同名项目和同一批静态文件，不另建项目。' : ''}

脚本（凭据只由本地进程处理）：
\`\`\`powershell
${clientScript.trim()}
\`\`\``;
}

function repositoryPrompt(origin: string, target: PagesAgentTarget, commitSha: string, directory: string) {
  const encodedDirectory = encodeURIComponent(directory).replaceAll("'", '%27');
  const args = `-RepositoryId ${target.repositoryId} -CommitSha '${commitSha}' -EncodedDirectory '${encodedDirectory}' -ExpectedActiveId '${target.activeId ?? 'none'}' -ExpectedSourceRevision '${target.sourceRevision ?? 'none'}'${target.activeId ? ' -AllowReplace' : ''}${target.sourceEnabled ? ' -AllowPause' : ''}`;
  return `请把 WHU-hub 上已有项目（ID ${target.repositoryId}）中已选定的提交和目录发布到 Pages。由官网直接读取仓库文件，不读取本地工作区，不克隆或构建，不上传文件，不创建或修改仓库，也不改仓库可见性。
我同意将所选静态目录公开到互联网。${target.activeId ? '我同意替换当前公开版本。' : '不允许覆盖已有发布。'}${target.sourceEnabled ? '我同意本次发布成功后暂停分支自动部署。' : '不允许暂停分支自动部署。'}

${promptInstructions(origin, args, false)}`;
}

function localPrompt(origin: string, name: string) {
  return `请把我指定的本地网页部署到 WHU-hub Pages。新项目名：${name}。我同意创建全校可见的项目、提交本次静态网页文件，并将网页公开到互联网；不要改写已有项目。

1. 只访问我指定的本地项目目录。如果对话没有明确目录，请先问我，不要猜测或扫描其他目录。必要时在本地构建或静态导出并预览。入口必须是 index.html，资源使用相对路径。如果只能依赖后端或无法静态导出，停止。
2. 单文件使用 HTML，多文件把静态产物打包为 ZIP。只提交可发布产物，不提交框架原始源码、整个仓库、密钥、个人信息、课程作业或未获授权内容。最多 ${pagesLimits.files} 个文件、单文件 ${pagesLimits.fileMiB} MiB、合计 ${pagesLimits.siteMiB} MiB。
3. 使用下面的指令。官网会创建项目、提交到 site/，再从该提交发布网页。

${promptInstructions(origin, `-ProjectName '${name}' -Artifact 'YOUR_FILE'`, true)}`;
}

export default function PagesAgentDeploy({ me }: { me: MeResponse }) {
  const promptField = useRef<HTMLTextAreaElement>(null);
  const [message, setMessage] = useState('');
  const [page, setPage] = useState(1), [id, setId] = useState(''), [consent, setConsent] = useState('');
  const [name, setName] = useState(''), [refInput, setRefInput] = useState(''), [ref, setRef] = useState(''), [selected, setSelected] = useState<string>();
  const status = useQuery({ queryKey: ['pages-status', me.user!.id], queryFn: ({ signal }) => request<PagesStatus>(API + '/sites/status', signal) });
  const enabled = status.data?.agentDeploy === true && !status.data.maintenance;
  const repos = useQuery({ queryKey: ['campus-picker-repos', me.user!.id, page], enabled,
    queryFn: ({ signal }) => request<RepoPage>(`${API}/repos?scope=mine&page=${page}&limit=20`, signal) });
  const local = id === localProject, existing = enabled && !!id && !local;
  const target = useQuery({ queryKey: ['pages-agent-target', me.user!.id, id], enabled: existing, retry: false,
    queryFn: ({ signal }) => request<PagesAgentTarget>(`${pagesAgentApi}/targets/${id}`, signal) });
  const source = useQuery({ queryKey: ['pages-agent-source', me.user!.id, id, ref], enabled: existing, retry: false,
    queryFn: ({ signal }) => request<RepositorySource>(`${pagesAgentApi}/targets/${id}/source${ref ? '?' + new URLSearchParams({ ref }) : ''}`, signal) });
  const state = target.data, directories = source.data?.directories ?? [];
  const directory = directories.length === 1 ? directories[0] : directories.includes(selected ?? '/') ? selected : undefined;
  const approval = state && source.data && directory !== undefined ?
    JSON.stringify([state.repositoryId, state.activeId, state.sourceRevision, state.sourceEnabled, source.data.commitSha, directory]) : '';
  const requiresSideEffect = !!(state?.activeId || state?.sourceEnabled);
  const prompt = !enabled ? '' : local ? isPagesAgentProjectName(name) ? localPrompt(window.location.origin, name) : '' :
    state && source.data && directory !== undefined && !target.isFetching && !target.error && !source.isFetching && !source.error &&
      refInput.trim() === ref && (!requiresSideEffect || consent === approval) ? repositoryPrompt(window.location.origin, state, source.data.commitSha, directory) : '';

  function resetPrompt() { setConsent(''); setMessage(''); }
  function selectProject(value: string) { setId(value); setRefInput(''); setRef(''); setSelected(undefined); resetPrompt(); }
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
      <div><span className="campus-kicker"><Sparkles size={16} />静态网站 · Pages</span><h1>AI 一键部署</h1><p>发布网站上的已有项目，或从本地网页新建项目并发布。</p></div>
      <Link className="button secondary" to="/sites"><ArrowLeft size={16} />返回静态网站</Link>
    </header>
    <section className="campus-panel" aria-labelledby="pages-agent-prompt-title">
      <h2 id="pages-agent-prompt-title">把这段提示词发给 AI Agent</h2>
      <p>把指令发给能运行 PowerShell 的 AI Agent。不用装 CLI，Agent 不操作浏览器；需要时由你在官网连接账号。</p>
      {status.isPending && <p role="status">正在检查 AI 部署配置…</p>}
      {status.error && <p role="alert" className="inline-error">{status.error.message}</p>}
      {status.data && !enabled && <p className="campus-notice">当前服务尚未开放 AI 直传。你仍可从项目 Pages 设置发布。</p>}
      {enabled && <>
        <label className="campus-field">选择项目<select value={id} onChange={event => selectProject(event.target.value)}>
          <option value="">请选择项目</option><option value={localProject}>本地项目（新建并部署）</option>
          {repos.data?.items.filter(repo => repo.permissions.admin && repo.visibility === 'campus' && !repo.archived).map(repo => <option value={repo.id} key={repo.id}>{repo.owner}/{repo.name}</option>)}
        </select></label>
        {!local && <div className="campus-actions"><button type="button" className="text-link" disabled={page === 1} onClick={() => { setPage(page - 1); selectProject(''); }}>上一页</button><span>第 {page} 页</span><button type="button" className="text-link" disabled={!repos.data || page * 20 >= repos.data.total} onClick={() => { setPage(page + 1); selectProject(''); }}>下一页</button></div>}
        {local && <><p>在 AI 对话里指定本地目录。AI 将静态产物提交到一个新的全校可见项目，再发布网页。</p><label className="campus-field">新项目名称
          <input value={name} maxLength={100} spellCheck={false} autoComplete="off" placeholder="my-website" onChange={event => { setName(event.target.value); resetPrompt(); }} />
          <small>可使用小写字母、数字、点、下划线和短横线；以字母或数字开头，不能以 .git 结尾。</small>
        </label></>}
        {existing && <>
          <p>直接使用仓库中已提交的静态文件，不需要 AI 打开本地工作区。</p>
          <form onSubmit={event => { event.preventDefault(); const next = refInput.trim(); if (next === ref) { void source.refetch(); } setRef(next); setSelected(undefined); resetPrompt(); }}>
            <label className="campus-field">分支或提交
              <input list="pages-agent-branches" value={refInput} placeholder={source.data?.defaultBranch ?? '默认分支'} maxLength={256} spellCheck={false} onChange={event => { setRefInput(event.target.value); resetPrompt(); }} />
            </label>
            <datalist id="pages-agent-branches">{source.data?.branches.map(branch => <option key={branch} value={branch} />)}</datalist>
            <button className="button secondary small" type="submit" disabled={source.isFetching}>查找发布目录</button>
          </form>
          {(target.isFetching || source.isFetching) && <p role="status">正在核验项目和查找静态目录…</p>}
          {directories.length > 0 && <label className="campus-field">静态目录
            <select value={directory ?? '/'} onChange={event => { setSelected(event.target.value); resetPrompt(); }}>
              <option disabled value="/">请选择静态目录</option>{directories.map(path => <option key={path} value={path}>{path || '仓库根目录'}</option>)}
            </select><small>固定提交：{source.data?.commitSha.slice(0, 12)}</small>
          </label>}
          {source.data?.guidance && <p className="campus-notice">{source.data.guidance}</p>}
          {requiresSideEffect && <label className="campus-check"><input type="checkbox" disabled={!approval} checked={!!approval && consent === approval} onChange={event => setConsent(event.target.checked ? approval : '')} />允许本次 AI 发布{state?.activeId && '替换当前公开版本'}{state?.activeId && state?.sourceEnabled && '，并'}{state?.sourceEnabled && '在成功后暂停分支自动部署'}。</label>}
        </>}
        {!local && (repos.error || target.error || source.error) && <p role="alert" className="inline-error">{(repos.error || target.error || source.error)?.message}</p>}
      </>}
      <div className="campus-actions">
        <button type="button" className="button primary" disabled={!prompt} onClick={copyPrompt}><Clipboard size={16} />复制 AI 部署指令</button>
        {enabled && state && !target.isFetching && !target.error && me.collaborationFeatures?.vsixWorkbench && <button type="button" className="button secondary" onClick={() => void navigator.clipboard.writeText(`${window.location.origin}/repo/${state.repositoryId}`).then(() => setMessage('已复制项目地址。可在 VS Code 运行「珞珈代码：发布到珞珈 Pages」。'), () => setMessage('无法复制，请从项目页手动复制地址。'))}>复制 VS Code 发布目标</button>}
        <span role="status">{message}</span>
      </div>
      {prompt && <label className="campus-field">部署提示词<textarea ref={promptField} value={prompt} readOnly rows={10} /></label>}
      <p className="campus-notice">复制本身不会发布。把指令发送给 AI 即表示同意将所选静态网页发布到互联网。任何拿到链接的人都可以访问。</p>
    </section>
  </div>;
}
