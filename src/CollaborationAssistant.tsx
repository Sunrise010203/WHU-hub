import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import type { AiStatus, BuildLog, CollaborationAnswer, CollaborationQuestion, CollaborationTask, Discussion, MeResponse, PullRequest, Repository } from '../shared/contracts';
import { API, ApiFailure, request } from './api';
import AssistantDock from './AssistantDock';
import AssistantMarkdown from './AssistantMarkdown';

const titles: Record<CollaborationTask, string> = { 'issue-analysis': '分析 Issue', 'pr-summary': 'PR 总结', 'pr-review': '审查建议', 'build-diagnosis': '诊断构建日志' };
export default function CollaborationAssistant({ me, repo, item }: { me: MeResponse; repo: Repository; item?: Discussion | PullRequest }) {
  const [open, setOpen] = useState(false), [task, setTask] = useState<CollaborationTask>(item ? ('headSha' in item ? 'pr-summary' : 'issue-analysis') : 'build-diagnosis');
  const [question, setQuestion] = useState(''), [consentFor, setConsentFor] = useState(''), [answer, setAnswer] = useState<CollaborationAnswer | null>(null);
  const [source, setSource] = useState<'manual' | 'gitea'>('manual'), [raw, setRaw] = useState(''), [run, setRun] = useState(''), [job, setJob] = useState('');
  const [preview, setPreview] = useState<BuildLog | null>(null), [fileError, setFileError] = useState('');
  const controller = useRef<AbortController | null>(null), alive = useRef(true), generation = useRef(0);
  useEffect(() => { alive.current = true; return () => { alive.current = false; controller.current?.abort(); }; }, []);
  const root = `/repos/${repo.id}`, isPull = !!item && 'headSha' in item;
  const status = useQuery({ queryKey: ['ai-status', me.user!.id], enabled: open, queryFn: ({ signal }) => request<AiStatus>(`${API}/ai/status`, signal) });
  const providerKey = `${status.data?.providerOrigin}:${status.data?.model}`, consent = consentFor === providerKey;
  const available = status.data?.configured === true && !status.error;
  function reset() { generation.current++; controller.current?.abort(); setAnswer(null); setPreview(null); setConsentFor(''); setFileError(''); read.reset(); generate.reset(); }
  const read = useMutation({ retry: false, gcTime: 0, mutationFn: async () => {
    const version = generation.current;
    controller.current = new AbortController();
    const log = source === 'manual'
      ? await request<BuildLog>(`${API}${root}/ai/log-preview`, controller.current.signal, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': me.csrfToken }, body: JSON.stringify({ log: raw }) })
      : await request<BuildLog>(`${API}${root}/ai/build-log?${new URLSearchParams({ run, job })}`, controller.current.signal);
    return { log, version };
  }, onSuccess: ({ log, version }) => { if (alive.current && version === generation.current) setPreview(log); } });
  const generate = useMutation({ retry: false, gcTime: 0, mutationFn: async () => {
    let input: CollaborationQuestion;
    if (item && task === 'issue-analysis') input = { task, number: item.number, updatedAt: item.updatedAt, consent: true, question };
    else if (item && 'headSha' in item && (task === 'pr-summary' || task === 'pr-review')) input = { task, number: item.number, head: item.headSha, base: item.baseSha, consent: true, question };
    else if (task === 'build-diagnosis' && preview) input = source === 'manual'
      ? { task, source, log: preview.text, question, consent: true }
      : { task, source, run: Number(run), job: Number(job), logHash: preview.hash, question, consent: true };
    else throw new Error('请先读取并检查日志预览。');
    controller.current = new AbortController();
    const version = generation.current;
    const result = await request<CollaborationAnswer>(`${API}${root}/ai-collaboration`, controller.current.signal, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': me.csrfToken }, body: JSON.stringify(input) });
    return { result, version };
  }, onSuccess: ({ result, version }) => { if (alive.current && version === generation.current) setAnswer(result); },
    onError: error => { if (alive.current) { setAnswer(null); if (error instanceof ApiFailure && [401, 404].includes(error.status)) { setPreview(null); setRaw(''); setConsentFor(''); } } }
  });
  const busy = generate.isPending || read.isPending;
  function sourceLink(index: number) {
    const s = answer!.sources[index], label = s.kind === 'code' || s.kind === 'diff' ? `${s.path}:L${s.startLine}-L${s.endLine}` : s.kind === 'log' ? `日志:L${s.startLine}` : `${s.kind === 'issue' ? '讨论' : '评论'} #${s.number}`;
    const url = s.kind === 'code' ? `/repo/${repo.id}?${new URLSearchParams({ ref: s.commitSha!, path: s.path! })}#L${s.startLine}` : s.kind === 'diff' ? `/repo/${repo.id}/pulls/${item!.number}#pr-diff` : s.kind === 'log' ? '#build-log-preview' : `/repo/${repo.id}/${isPull ? 'pulls' : 'issues'}/${item!.number}`;
    return <li key={index}><Link to={url} onClick={() => { if (s.kind !== 'log' && window.matchMedia('(max-width: 1199px)').matches) setOpen(false); }}>{label}</Link></li>;
  }
  return <AssistantDock open={open} setOpen={setOpen} title="AI 协作助手"><div className="ai-body">
    <p className="ai-intro">{item ? '基于真实讨论、固定提交及过滤后的差异提供建议。' : '解释已有构建日志，不启动 CI 或执行任何命令。'}所有结论需人工核验。</p>
    <div className="ai-context"><code>{repo.owner}/{repo.name}</code>{item && <code>#{item.number} · {isPull ? (item as PullRequest).headSha.slice(0, 8) : item.updatedAt}</code>}</div>
    {status.isPending && <p role="status">正在检查模型配置…</p>}
    {status.error && <p role="alert">无法读取 AI 配置。<button onClick={() => status.refetch()}>重试配置</button></p>}
    {status.data && !available && <p className="ai-unavailable">AI 助手尚未配置，请管理员配置模型服务后重启。不会生成示例回答。</p>}
    {available && <p className="ai-provider">模型服务 <strong>{status.data?.providerOrigin}</strong><span>{status.data?.model}</span></p>}
    {isPull && <div className="ai-suggestions" aria-label="分析任务">{(['pr-summary', 'pr-review'] as const).map(value => <button key={value} aria-pressed={task === value} disabled={busy} onClick={() => { reset(); setTask(value); }}>{titles[value]}</button>)}</div>}
    {!item && <div className="ai-log-input">
      <label>日志来源<select value={source} disabled={busy} onChange={e => { reset(); setSource(e.target.value as 'manual' | 'gitea'); }}><option value="manual">手动提供（未核验 CI 来源）</option><option value="gitea">已有 Gitea Actions 日志</option></select></label>
      {source === 'manual' ? <><label htmlFor="build-log">粘贴构建日志</label><textarea id="build-log" rows={5} value={raw} disabled={busy} onChange={e => { reset(); setRaw(e.target.value); }} placeholder="最多 128 KiB / 20000 行；发送前请检查秘密。" /><label>或选择文本日志<input type="file" accept=".txt,.log,text/plain" disabled={busy} onChange={async e => {
        reset(); const file = e.target.files?.[0]; if (!file) return;
        if (file.size > 128 * 1024) { setFileError('日志不能超过 128 KiB。'); return; }
        const version = generation.current;
        try { const text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer()); if (alive.current && version === generation.current) setRaw(text); } catch { setFileError('请选择 UTF-8 文本日志。'); }
      }} /></label><p className="ai-note">手动日志与当前仓库、提交或 CI 状态的关联未经核验。</p></> : <><p className="ai-note">使用 Gitea Actions API 返回的 run.id 和 job.id（不是页面显示的 #运行序号）。只能读取当前项目已有且有权访问的日志；未启用 Actions 时请改用手动日志。</p><label>构建运行 ID<input type="number" min="1" value={run} disabled={busy} onChange={e => { reset(); setRun(e.target.value); }} /></label><label>任务 ID<input type="number" min="1" value={job} disabled={busy} onChange={e => { reset(); setJob(e.target.value); }} /></label></>}
      <button className="button secondary small" disabled={busy || (source === 'manual' ? !raw.trim() : !run || !job)} onClick={() => { setPreview(null); setAnswer(null); read.mutate(); }}>读取日志预览</button>
      {read.error && <p role="alert" className="inline-error">{read.error.message}</p>}{fileError && <p role="alert">{fileError}</p>}
      {preview && <details open id="build-log-preview" className="ai-log-preview"><summary>脱敏预览 · {preview.totalLines} 行 · 检测脱敏 {preview.redactions} 处</summary><p className="ai-note">仍需人工检查，脱敏不能保证覆盖全部秘密。{preview.source === 'gitea' ? `Gitea · ${preview.commitSha?.slice(0, 12)} · ${preview.status}` : '手动来源未核验'}</p><pre>{preview.text}</pre><small>SHA-256 {preview.hash}</small></details>}
    </div>}
    {answer && <section aria-label="协作分析结果"><div className="ai-answer"><AssistantMarkdown>{answer.answer}</AssistantMarkdown></div><p className="ai-note">{new Date(answer.generatedAt).toLocaleString('zh-CN')} · {answer.commitSha?.slice(0, 12) || '未绑定代码提交'}</p><details className="ai-sources"><summary>已提供的来源 · {answer.sources.length}</summary><p>来源已提供给模型，不代表每条结论已验证；Diff 行号对应完整统一 Diff。</p><ul>{answer.sources.map((_, i) => sourceLink(i))}</ul><p>上下文 SHA-256 <code>{answer.contextHash}</code></p></details>{answer.warnings.map(warning => <p key={warning} className="ai-coverage">{warning}</p>)}</section>}
    </div><form onSubmit={e => { e.preventDefault(); if (available && consent && !busy) { setAnswer(null); generate.mutate(); } }}>
      <label htmlFor="collab-ai-question" className="ai-question-label">补充关注点（可选）</label><textarea id="collab-ai-question" rows={2} maxLength={2000} value={question} disabled={busy || !available} onChange={e => setQuestion(e.target.value)} placeholder="例如：重点分析权限边界与测试缺口" />
      <label className="ai-consent"><input type="checkbox" checked={consent} disabled={!available || busy} onChange={e => setConsentFor(e.target.checked ? providerKey : '')} /><span>我已检查敏感信息，同意将相关讨论、差异、检索代码或日志发送至 {status.data?.providerOrigin || '模型服务'}，发送后无法撤回。</span></label>
      <div className="ai-submit"><span>只读 · 人工决策</span><button className="button primary small" disabled={!available || !consent || busy || (!item && !preview)}>{generate.isPending ? '正在分析…' : titles[task]}</button></div>
      {generate.isPending && <p role="status">正在检索并分析，不会修改项目…</p>}{generate.error && <p role="alert" className="inline-error">{generate.error.message} 请检查来源后重试。</p>}
    </form><p className="ai-disclaimer">按预算选择上下文，不是完整审计。切换讨论、PR 版本或日志来源后清空结果；AI 可能出错。</p></AssistantDock>;
}
