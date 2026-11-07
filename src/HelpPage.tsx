import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import type { MeResponse, RepoPage } from '../shared/contracts';
import { API, request } from './api';
import { useDisplayMode } from './DisplayMode';
import './help.css';
import { NextStepPreference } from './NextStep';

export default function HelpPage({ me }: { me: MeResponse }) {
  const { mode, setMode } = useDisplayMode(), [params] = useSearchParams();
  const [selected, select] = useState(params.get('repo') || ''), [step, setStep] = useState(0);
  const key = `luojia:guide-progress:${me.user!.id}`;
  const [done, setDone] = useState<number[]>(() => { try { const data = JSON.parse(localStorage.getItem(key) || '[]'); return Array.isArray(data) ? data.filter(value => Number.isInteger(value) && value >= 0 && value < 4) : []; } catch { return []; } });
  const repos = useQuery({ queryKey: ['repos', me.user!.id, 'guide'], queryFn: ({ signal }) => request<RepoPage>(`${API}/repos?scope=mine&page=1&limit=12`, signal) });
  const options = repos.data?.items.filter(repo => repo.permissions.write && !repo.empty && !repo.archived) || [];
  const current = options.find(repo => String(repo.id) === selected), target = current ? `/repo/${current.id}` : '/projects';
  const steps = [
    { title: '选择项目', action: '打开我的项目', to: '/projects', text: '打开你有写入权限的项目。还没有项目时，先创建一个，保持“成员可见”即可。', expected: '能看到项目名称，以及“上传代码”入口。' },
    { title: '选择文件', action: '前往上传代码', to: current ? `${target}/upload` : '/projects', text: '点击“上传代码”，选择一个文本文件。可下载下面的 hello.py 作为第一次练习，不需要安装 Git。', expected: '上传面板列出 hello.py，文件路径和内容正确。' },
    { title: '核对并提交', action: '前往上传面板', to: current ? `${target}/upload` : '/projects', text: mode === 'light' ? '填写一句修改说明，点击“核对文件差异”。检查新增与删除内容，勾选确认，再点“上传代码并提交审核”。平台会自动管理审核分支。' : '填写说明与独立新分支，核对文件差异并确认提交。保存成功后点“继续创建修改审核”，检查目标和来源分支，再提交 PR。', expected: me.mode === 'demo' ? '示例环境只能预览差异，真实提交按钮禁用。' : '看到“提交已完成”及查看审核或继续创建审核的入口。' },
    { title: '找到审核记录', action: '打开修改审核', to: current ? `${target}/pulls` : '/projects', text: '打开修改审核，查看自己的文件差异，再邀请同伴阅读和评论。审核提交成功不代表已经合并，是否合并要看记录的状态。', expected: '找到自己的审核编号、修改内容和“进行中”状态。轻量模式再次上传，会追加到同一个未关闭的审核。' },
  ];
  const active = steps[step];
  function mark() { const next = done.includes(step) ? done.filter(x => x !== step) : [...done, step]; setDone(next); try { localStorage.setItem(key, JSON.stringify(next)); } catch {} }
  return <div className="task-guide"><header className="task-guide-heading"><h1>完成第一次上传与审核</h1><p>用一个示例文件走完流程。提交前，你始终可以核对修改。</p>{mode === 'professional' && <button className="button secondary" onClick={() => setMode('light')}>使用轻量模式跟随教程</button>}</header>
    {me.mode === 'demo' && <p className="collab-notice">当前为示例环境，可练习选择文件和预览差异；创建真实提交与审核需要连接 Gitea。</p>}
    <div className="guide-project"><label>练习项目（最近 12 个项目中的可写项目）<select value={current ? selected : ''} onChange={event => select(event.target.value)}><option value="">先选择一个项目</option>{options.map(repo => <option key={repo.id} value={repo.id}>{repo.owner}/{repo.name}</option>)}</select></label><Link className="button secondary" to="/projects/new">创建项目</Link><Link className="text-link" to="/projects">查看所有项目</Link></div>
    {repos.error && <p role="alert">项目列表读取失败。<button className="text-link" onClick={() => repos.refetch()}>重新读取</button></p>}
    <section className="guide-next-step-setting" aria-label="操作引导设置"><NextStepPreference /></section><div className="guide-task-layout"><nav className="guide-task-steps" aria-label="首次协作步骤">{steps.map((item, i) => <button key={item.title} aria-current={i === step ? 'step' : undefined} onClick={() => setStep(i)}><span>{done.includes(i) ? '✓' : i + 1}</span>{item.title}</button>)}</nav><section className="guide-task-content" aria-live="polite"><h2>{step + 1}. {active.title}</h2><p>{active.text}</p><div className="guide-expected"><strong>完成后应看到</strong><p>{active.expected}</p></div><div className="guide-task-actions"><Link className="button primary" to={active.to}>{!current && step > 0 ? '先选择一个项目' : active.action}</Link>{step === 1 && <a className="button secondary" href="/samples/hello.py" download="hello.py">下载示例 hello.py</a>}</div><label className="guide-self-check"><input type="checkbox" checked={done.includes(step)} onChange={mark} />我已完成这一步</label><small>勾选仅记录你的学习进度，不代表服务器操作已完成。</small><div className="guide-pagination"><button className="button secondary" disabled={step === 0} onClick={() => setStep(step - 1)}>上一步</button><button className="button secondary" disabled={step === 3} onClick={() => setStep(step + 1)}>下一步</button><span>已自查 {done.length}/4 步</span></div></section></div>
    <section className="guide-recovery"><h2>遇到这些情况怎么办</h2><details><summary>提示版本已变化或文件冲突</summary><p>点击“读取最新版本并重新核对”。逐个选择保留现有版本或采用本次上传；需要保留双方内容时先手工编辑，再核对并重新确认。不要直接重复提交旧版本。</p></details><details><summary>上传结果待核对，或网络中断</summary><p>用“核对原目标状态”和审核列表检查原分支与提交。页面锁定重复写入时，不要另换分支重发，以免重复提交。</p></details><details><summary>没有上传权限，或文件不被支持</summary><p>联系项目负责人分配写入权限。网页上传仅支持小批量 UTF-8 文本；限制会在上传面板列出，大文件或二进制请使用原生协作空间与 Git。</p></details><details><summary>如何邀请同伴或使用专业 Git</summary><p>管理员在项目“更多 → 成员管理”添加成员；专业模式在顶部直接显示全部栏目。可分配只读、写入或管理员，课程作业保持成员可见。学校统一登录尚未接入，当前账号不等同于学校身份认证。</p><Link className="text-link" to={current?.permissions.admin ? `${target}/members` : '/projects'}>选择项目管理成员</Link></details><details><summary>原审核已关闭或合并</summary><p>未合并的已关闭自动审核需单独确认重新打开，再核对和上传。已合并后的新周期、已删除草稿分支恢复目前不支持自动处理，请使用专业模式独立新分支或原生协作空间。</p></details></section>
  </div>;
}
