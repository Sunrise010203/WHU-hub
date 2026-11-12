import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import type { MeResponse, RepoPage } from '../shared/contracts';
import { API, request } from './api';
import { useDisplayMode } from './DisplayMode';
import './help.css';
import { NextStepPreference } from './NextStep';

export default function FirstUploadGuide({ me }: { me: MeResponse }) {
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
  return <div className="task-guide">
    <section className="guide-preparation" aria-labelledby="guide-preparation-title">
      <header className="guide-section-heading"><h3 id="guide-preparation-title">准备项目</h3><span>先选定项目，再开始练习</span></header>
      <div className="guide-project"><label>练习项目<select value={current ? selected : ''} onChange={event => select(event.target.value)}><option value="">先选择一个项目</option>{options.map(repo => <option key={repo.id} value={repo.id}>{repo.owner}/{repo.name}</option>)}</select></label><Link className="button secondary" to="/projects/new">创建项目</Link><Link className="text-link" to="/projects">查看所有项目</Link></div>
      <p className="guide-project-hint">仅列出最近 12 个项目中已初始化、可写且未归档的项目。</p>
      {repos.error && <p role="alert">项目列表读取失败。<button className="text-link" onClick={() => repos.refetch()}>重新读取</button></p>}
      {mode === 'professional' && <div className="guide-mode-note"><span>当前按专业 Git 流程练习。</span><button className="text-link" onClick={() => setMode('light')}>使用轻量模式跟随教程</button></div>}
    </section>
    <section className="guide-walkthrough" aria-labelledby="guide-walkthrough-title">
      <header className="guide-section-heading"><h3 id="guide-walkthrough-title">跟随步骤操作</h3><span>已自查 {done.length}/4 步</span></header>
      <nav className="guide-task-steps" aria-label="首次协作步骤">{steps.map((item, i) => <button key={item.title} aria-current={i === step ? 'step' : undefined} onClick={() => setStep(i)}><span>{done.includes(i) ? '✓' : i + 1}</span>{item.title}</button>)}</nav>
      <section className="guide-task-content" aria-live="polite"><h4>{step + 1}. {active.title}</h4><p>{active.text}</p>
        <div className="guide-expected"><strong>完成后应看到</strong><p>{active.expected}</p></div>
        <div className="guide-task-actions"><Link className="button primary" to={active.to}>{!current && step > 0 ? '先选择一个项目' : active.action}</Link>{step === 1 && <a className="button secondary" href="/samples/hello.py" download="hello.py">下载示例 hello.py</a>}</div>
        <div className="guide-self-check"><label><input type="checkbox" checked={done.includes(step)} onChange={mark} />我已完成这一步</label><small>勾选仅记录你的学习进度，不代表服务器操作已完成。</small></div>
        <div className="guide-pagination"><button className="button secondary" disabled={step === 0} onClick={() => setStep(step - 1)}>上一步</button><button className="button secondary" disabled={step === 3} onClick={() => setStep(step + 1)}>下一步</button></div>
      </section>
    </section>
    <details className="guide-preferences"><summary>教程与引导设置</summary><section className="guide-next-step-setting" aria-label="操作引导设置"><NextStepPreference /></section></details>
    <section className="guide-recovery"><h3>遇到问题</h3><div className="guide-recovery-links">{[
      ['conflicts', '版本变化或文件冲突'], ['uncertain', '网络中断或结果待核对'], ['files', '文件不受支持或草稿问题'], ['access', '登录、成员权限与项目可见性'], ['auto-pr', '原审核已关闭、合并或草稿待恢复'],
    ].map(([topic, label]) => <Link key={topic} to={`/help?topic=${topic}${current ? '&repo=' + current.id : ''}`}>{label}</Link>)}</div></section>
  </div>;
}
