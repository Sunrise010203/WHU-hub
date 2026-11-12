import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import type { ReactNode } from 'react';
import { TRIAL_VERSION as VERSION, TRIAL_DATA_RULE, ENVIRONMENT_HELP } from './environment';
import './testing.css';
import { FieldError, FormErrorSummary, focusField, type FieldIssue } from './FormFeedback';
import { TEST_TASKS as TASKS } from './testing-content';


const DRAFT = 'whu-test-feedback-draft-v1';
type Draft = { tasks: string[]; ease: string; visual: string; readability: string; confidence: string; problem: string; expected: string; actual: string; aesthetic: string; priority: string };
const blank = (): Draft => ({ tasks: TASKS.map(() => 'skipped'), ease: '', visual: '', readability: '', confidence: '', problem: '', expected: '', actual: '', aesthetic: '', priority: '' });

function TrialBar() {
  return <div className="trial-bar"><Link to={ENVIRONMENT_HELP}>体验测试 · 样例数据</Link><nav aria-label="体验测试导航"><Link to="/testing">测试任务</Link><Link to="/testing/feedback">提交反馈</Link></nav></div>;
}
function Tasks() {
  return <main className="trial-page"><div className="trial-intro"><span className="trial-kicker">珞珈代码 · 第一轮体验测试</span><h1>试着用，再告诉我们。</h1><p>约 15 分钟。请按自己的理解操作；遇到困难也是有用的反馈，不需要硬把任务做完。</p><div className="trial-actions"><Link className="button primary" to="/">开始体验</Link><a className="button secondary" href="/testing-task-sheet.md" download>下载任务单</a><Link className="text-link" to="/testing/feedback">直接填写反馈 →</Link></div></div>
    <aside className="trial-scope"><strong>这次可以测试什么？</strong><p>当前界面、代码阅读、布局调整，以及样例项目、讨论和成员操作。{TRIAL_DATA_RULE} <Link to={ENVIRONMENT_HELP}>查看数据与功能说明</Link></p><p>真实 Git 上传、模型回答、CI、安全扫描和 Coding Agent 暂未启用。这是体验环境；请勿填写真实账号密码、科研源码或个人信息。</p></aside>
    <ol className="trial-task-list">{TASKS.map((task, index) => <li key={task.title}><span className="trial-task-number">{index + 1}</span><div><div className="trial-task-heading"><h2>{task.title}</h2><small>{task.time}</small></div><p>{task.action}</p><p className="trial-observe">留意：{task.observe}</p></div></li>)}</ol>
    <section className="trial-finish"><h2>最想让我们先改哪一处？</h2><p>功能问题请写清复现步骤；审美建议请指出具体的文字、区域、颜色或间距。</p><Link className="button primary" to="/testing/feedback">填写反馈</Link></section><footer className="trial-footer">测试版本 {VERSION} · 不代表学校正式服务</footer></main>;
}
function Feedback() {
  const [draft, setDraft] = useState<Draft>(() => { try { return { ...blank(), ...JSON.parse(localStorage.getItem(DRAFT) || '{}') }; } catch { return blank(); } });
  const [consent, setConsent] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState(''), [receipt, setReceipt] = useState('');
  useEffect(() => { try { localStorage.setItem(DRAFT, JSON.stringify(draft)); } catch {} }, [draft]);
  const [issues, setIssues] = useState<FieldIssue[]>([]);
  const field = (name: keyof Draft, value: string) => { setDraft(previous => ({ ...previous, [name]: value })); setIssues(previous => previous.filter(issue => issue.id !== 'feedback-' + name)); };
  const problem = (key: string) => issues.find(issue => issue.id === 'feedback-' + key)?.message;
  async function submit(event: React.FormEvent) {
    event.preventDefault(); if (busy) return;
    const next = [['ease', '操作是否容易理解'], ['visual', '整体视觉是否舒服'], ['readability', '文字与重点是否清楚'], ['confidence', '操作结果是否让你确定']].filter(([key]) => !draft[key as keyof Draft]).map(([key, label]) => ({ id: 'feedback-' + key, message: '请为“' + label + '”选择 1 到 5 分。' }));
    if (!draft.problem.trim() && !draft.aesthetic.trim() && !draft.priority.trim()) next.push({ id: 'feedback-problem', message: '请至少填写一处功能问题、外观建议或优先改进项；未发现问题也可以如实填写。' });
    if (!consent) next.push({ id: 'feedback-consent', message: '提交前请确认是否同意将反馈用于项目改进。' });
    setIssues(next); if (next.length) { focusField(next[0].id); return; }
    setBusy(true); setError('');
    try {
      const meResponse = await fetch('/api/portal/v1/me');
      if (!meResponse.ok) throw new Error('暂时无法连接测试服务，请保留输入后重试。');
      const me = await meResponse.json();
      let id = sessionStorage.getItem('whu-feedback-submit-id');
      if (!id) { id = crypto.randomUUID(); sessionStorage.setItem('whu-feedback-submit-id', id); }
      const device = `${/Android|iPhone|iPad|Mobile/i.test(navigator.userAgent) ? '手机/平板' : '电脑'} · ${innerWidth}px · ${/Edg\//.test(navigator.userAgent) ? 'Edge' : /Chrome\//.test(navigator.userAgent) ? 'Chrome' : /Safari\//.test(navigator.userAgent) ? 'Safari' : '其他浏览器'}`;
      const response = await fetch('/api/testing/feedback', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': me.csrfToken }, body: JSON.stringify({ ...draft, id, device, consent }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error?.message || '提交失败，请稍后重试。');
      setReceipt(result.receipt); localStorage.removeItem(DRAFT); sessionStorage.removeItem('whu-feedback-submit-id');
    } catch (error) { setError(error instanceof Error ? error.message : '提交失败，请稍后重试。'); }
    finally { setBusy(false); }
  }
  if (receipt) return <main className="trial-page"><div className="trial-intro"><span className="trial-kicker">反馈已提交</span><h1>我们收到了。</h1><p role="status">反馈编号：{receipt}。内容已保存在测试服务端，感谢你帮我们发现问题。</p><Link className="button primary" to="/">返回体验</Link></div></main>;
  return <main className="trial-page"><Link className="text-link" to="/testing">← 返回测试任务</Link><div className="trial-intro"><span className="trial-kicker">约 3 分钟 · 不收集姓名和联系方式</span><h1>告诉我们，你的真实感受。</h1><p>反馈仅用于改进项目的功能与界面。草稿保存在当前浏览器，提交后保存在测试服务端，不向其他测试者展示。</p></div><form className="trial-form" noValidate onSubmit={submit}><FormErrorSummary issues={issues} />
    <fieldset><legend>1. 每项任务完成得怎么样？</legend>{TASKS.map((task, index) => <label className="trial-task-result" key={task.title}><span>{index + 1}. {task.title}</span><select aria-label={`${task.title}完成情况`} value={draft.tasks[index]} onChange={event => setDraft(previous => ({ ...previous, tasks: previous.tasks.map((value, i) => i === index ? event.target.value : value) }))}><option value="skipped">没有尝试 / 不适用</option><option value="done">独立完成</option><option value="help">得到提示后完成</option><option value="failed">尝试但未完成</option></select></label>)}</fieldset>
    <fieldset><legend>2. 四项评分</legend><p className="trial-hint">1 分最低，5 分最高。每项都请选择。</p><div className="trial-ratings">{[['ease', '操作是否容易理解'], ['visual', '整体视觉是否舒服'], ['readability', '文字与重点是否清楚'], ['confidence', '操作结果是否让你确定']] .map(([key, label]) => <label key={key}>{label}<select id={'feedback-' + key} required aria-label={label} aria-invalid={!!problem(key) || undefined} aria-describedby={problem(key) ? 'feedback-' + key + '-error' : undefined} value={draft[key as keyof Draft] as string} onChange={event => field(key as keyof Draft, event.target.value)}><option value="">请选择</option>{[1, 2, 3, 4, 5].map(n => <option key={n} value={n}>{n} 分{n === 1 ? ' · 很差' : n === 5 ? ' · 很好' : ''}</option>)}</select><FieldError id={'feedback-' + key + '-error'} message={problem(key)} /></label>)}</div></fieldset>
    <fieldset><legend>3. 功能上的问题</legend><label>卡在哪一步？<textarea id="feedback-problem" aria-invalid={!!problem('problem') || undefined} aria-describedby={problem('problem') ? 'feedback-problem-error' : undefined} aria-label="卡在哪一步？" maxLength={2000} rows={3} value={draft.problem} onChange={e => field('problem', e.target.value)} placeholder="例如：项目页 → 打开目录 → 拖动分界条，文件名被挡住。没有问题也可以写“未发现”。" /><FieldError id="feedback-problem-error" message={problem('problem')} /></label><div className="trial-two-columns"><label>你原本期待什么？<textarea aria-label="你原本期待什么？" maxLength={1500} rows={3} value={draft.expected} onChange={e => field('expected', e.target.value)} /></label><label>实际发生了什么？<textarea aria-label="实际发生了什么？" maxLength={1500} rows={3} value={draft.actual} onChange={e => field('actual', e.target.value)} /></label></div></fieldset>
    <fieldset><legend>4. 外观与优先改进</legend><label>哪里太挤、太空、看不清，或配色让你分不清重点？<textarea aria-label="哪里太挤、太空、看不清，或配色让你分不清重点？" maxLength={2000} rows={4} value={draft.aesthetic} onChange={e => field('aesthetic', e.target.value)} placeholder="请指出具体页面和区域；可以写截图中的位置或说明。" /></label><label>如果只改一处，你最希望先改什么？<textarea aria-label="如果只改一处，你最希望先改什么？" maxLength={800} rows={3} value={draft.priority} onChange={e => field('priority', e.target.value)} /></label></fieldset>
    <label className="trial-consent"><input id="feedback-consent" type="checkbox" checked={consent} aria-invalid={!!problem('consent') || undefined} aria-describedby={problem('consent') ? 'feedback-consent-error' : undefined} onChange={e => { setConsent(e.target.checked); setIssues(previous => previous.filter(issue => issue.id !== 'feedback-consent')); }} required /><span>我同意将任务结果、评分、反馈文字和设备类别用于本项目改进；内容不包含账号密码、真实源码或个人信息。</span></label><FieldError id="feedback-consent-error" message={problem('consent')} />{error && <p className="trial-error" role="alert">{error}</p>}<div className="trial-actions"><button type="submit" className="button primary" disabled={busy || !consent}>{busy ? '正在提交…' : '提交反馈'}</button><a className="text-link" href="/feedback-template.md" download>下载离线反馈表</a></div>
  </form><footer className="trial-footer">测试版本 {VERSION} · 页面刷新后可恢复未提交的草稿</footer></main>;
}
export default function TestingRoot({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  return <><TrialBar />{pathname === '/testing/feedback' ? <Feedback /> : pathname === '/testing' ? <Tasks /> : children}</>;
}
