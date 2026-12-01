import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ShieldCheck } from 'lucide-react';
import type { MeResponse } from '../shared/contracts';
import { pagesAgentApi, pagesAgentLogin, type PagesAgentPairing } from '../shared/pages-agent';
import { vsixSignalsApi } from '../shared/vsix-signals';
import { post } from './api';
import './campus.css';
import './workbench-ui.css';

export default function PagesAgentConnect({ me, workbench = false }: { me: MeResponse; workbench?: boolean }) {
  const [code, setCode] = useState(''), [project, setProject] = useState<PagesAgentPairing>(), [error, setError] = useState('');
  const [busy, setBusy] = useState(false), [connected, setConnected] = useState(false);
  const [revokeId, setRevokeId] = useState(''), [revoked, setRevoked] = useState(false);
  const api = workbench ? vsixSignalsApi : pagesAgentApi, available = !workbench || !!me.collaborationFeatures?.vsixSignals;
  const local = project && 'projectName' in project;
  const projectName = project ? 'projectName' in project ? project.projectName : project.repositoryName : '';
  async function connect() {
    setBusy(true); setError('');
    try {
      const result = await post<PagesAgentPairing>(api + `/device/${project ? 'bind' : 'preview'}`, me.csrfToken, { userCode: code.trim() });
      setProject(result);
      if (workbench && 'repositoryId' in result) { setRevokeId(String(result.repositoryId)); setRevoked(false); }
      if (project) setConnected(true);
    } catch (cause) { setError(cause instanceof Error ? cause.message : '连接失败，请重试。'); }
    finally { setBusy(false); }
  }
  async function revoke() {
    setBusy(true); setError(''); setRevoked(false);
    try { await post(vsixSignalsApi + '/device/revoke', me.csrfToken, { repositoryId: Number(revokeId) }); setRevoked(true); setConnected(false); setCode(''); setProject(undefined); }
    catch (cause) { setError(cause instanceof Error ? cause.message : '撤销失败，请重试。'); }
    finally { setBusy(false); }
  }
  const step = connected ? 3 : project ? 2 : 1;
  return <main className={`campus-page reading-page${workbench ? ' workbench-connect' : ''}`}><section className={`campus-panel${workbench ? ' workbench-pair-card' : ''}`}>
    <header className={workbench ? 'workbench-heading' : undefined}>
      <span className="campus-kicker">{workbench ? <><ShieldCheck size={16} aria-hidden="true" /> VS Code · 协作工作台</> : '静态网站 · Pages'}</span><h1>{workbench ? '连接项目只读协作信号' : '连接 AI Agent'}</h1>
      <p>{workbench ? '只为所选项目建立最长一小时的只读连接，不授予 Git、模型或 Pages 发布权限。' : '只输入你刚为自己的 AI 部署发起的连接码，不要使用他人发给你的码。连接只适用于下方显示的项目和操作。'}</p>
    </header>
    {workbench && me.user && available && <ol className="workbench-pair-progress" aria-label="配对进度">
      {['输入连接码', '核对项目', '返回 VS Code'].map((label, index) => <li key={label} aria-current={step === index + 1 ? 'step' : undefined}>{index + 1}. {label}</li>)}
    </ol>}
    {!me.user ? <a className="button primary" href={me.mode === 'gitea' ? workbench ? '/auth/login?destination=vsix-signals' : pagesAgentLogin : '/'}>登录 WHU-hub</a> : !available ? <p role="status">此门户未启用 VS Code 协作信号。</p> : connected ?
      <p role="status" className="campus-success">已连接 {projectName}。{workbench ? '回到 VS Code 继续。' : '回到 AI 对话，部署会继续，不用重新发送提示词。'}</p> :
      <form onSubmit={event => { event.preventDefault(); void connect(); }}>
        <p>当前账号：<strong>@{me.user.login}</strong></p>
        <label className="campus-field">连接码<input aria-describedby={workbench ? 'workbench-code-hint' : undefined} value={code} maxLength={12} autoComplete="off" spellCheck={false} disabled={busy} onChange={event => { setCode(event.target.value); setProject(undefined); setError(''); }} /></label>
        {workbench && !project && <p className="campus-muted" id="workbench-code-hint">只使用你在自己电脑上刚生成的连接码，不要输入他人发来的码。</p>}
        {project && <div className={workbench ? 'workbench-checkpoint' : undefined} role={workbench ? 'status' : undefined}><p>{local ? '新建并部署项目：' : '连接项目：'}<strong>{projectName}</strong></p>{workbench && <p className="campus-muted" id="workbench-code-hint">请确认项目及当前账号。课程信息还需要参与资格和作业仓库绑定。</p>}</div>}
        {local && <p>此连接允许在当前账号下创建这个全校可见的项目，提交静态网页，并将网页公开到互联网。</p>}
        <button type="submit" className="button primary" disabled={busy || !/^[a-f0-9]{12}$/i.test(code.trim())}>{busy ? '正在检查…' : local ? '允许新建并公开部署' : project ? '连接当前账号' : '核对项目'}</button>
      </form>}
    {workbench && me.user && available && <details className="workbench-revoke"><summary>管理已授权的项目</summary><form onSubmit={event => { event.preventDefault(); void revoke(); }}>
      <label className="campus-field">撤销连接的项目编号<input inputMode="numeric" value={revokeId} maxLength={15} disabled={busy} onChange={event => { setRevokeId(event.target.value); setRevoked(false); }} /></label>
      <button type="submit" className="button secondary" disabled={busy || !/^[1-9]\d{0,14}$/.test(revokeId)}>撤销当前账号的该项目连接</button>
      {revoked && <p role="status">已撤销当前登录会话中该项目的工作台连接。</p>}
    </form></details>}
    {error && <p role="alert" className="inline-error">{error}</p>}
    <p><Link className="text-link" to={workbench ? '/' : '/sites'}>{workbench ? '返回工作台' : '返回静态网站'}</Link></p>
  </section></main>;
}
