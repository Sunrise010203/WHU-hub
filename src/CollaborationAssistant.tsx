import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Send } from 'lucide-react';
import type { AiStatus, BuildLog, CollaborationAnswer, CollaborationQuestion, CollaborationTask, Discussion, MeResponse, PullRequest, Repository } from '../shared/contracts';
import { API, ApiFailure, request } from './api';
import AssistantDock from './AssistantDock';
import { AssistantExchange } from './AssistantChat';

const titles: Record<CollaborationTask, string> = { 'issue-analysis': '分析 Issue', 'pr-summary': 'PR 总结', 'pr-review': '审查建议', 'build-diagnosis': '诊断构建日志' };
export interface PresetBuildLog {
  run: number;
  job: number;
  requestId: number;
}
export default function CollaborationAssistant({ me, repo, item, presetBuildLog }: { me: MeResponse; repo: Repository; item?: Discussion | PullRequest; presetBuildLog?: PresetBuildLog | null }) {
  const [open, setOpen] = useState(false), [task, setTask] = useState<CollaborationTask>(item ? ('headSha' in item ? 'pr-summary' : 'issue-analysis') : 'build-diagnosis');
  const [question, setQuestion] = useState(''), [answer, setAnswer] = useState<CollaborationAnswer | null>(null);
  const [source, setSource] = useState<'manual' | 'gitea'>('manual'), [raw, setRaw] = useState(''), [run, setRun] = useState(''), [job, setJob] = useState('');
  const [preview, setPreview] = useState<BuildLog | null>(null), [fileError, setFileError] = useState('');
  const controller = useRef<AbortController | null>(null), alive = useRef(true), generation = useRef(0);
  const body = useRef<HTMLDivElement>(null), lastPresetId = useRef<number | null>(null);
  useEffect(() => { alive.current = true; return () => { alive.current = false; controller.current?.abort(); }; }, []);
  const root = `/repos/${repo.id}`, isPull = !!item && 'headSha' in item;
  const status = useQuery({ queryKey: ['ai-status', me.user!.id], enabled: open, queryFn: ({ signal }) => request<AiStatus>(`${API}/ai/status`, signal) });
  const available = status.data?.configured === true && !status.error;
  function reset() { generation.current++; controller.current?.abort(); setAnswer(null); setPreview(null); setFileError(''); read.reset(); generate.reset(); }
  const read = useMutation({ retry: false, gcTime: 0, mutationFn: async (override?: { source: 'manual' | 'gitea'; run: string; job: string }) => {
    const version = generation.current;
    controller.current = new AbortController();
    const targetSource = override?.source ?? source;
    const targetRun = override?.run ?? run;
    const targetJob = override?.job ?? job;
    const log = targetSource === 'manual'
      ? await request<BuildLog>(`${API}${root}/ai/log-preview`, controller.current.signal, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': me.csrfToken }, body: JSON.stringify({ log: raw }) })
      : await request<BuildLog>(`${API}${root}/ai/build-log?${new URLSearchParams({ run: targetRun, job: targetJob })}`, controller.current.signal);
    return { log, version };
  }, onSuccess: ({ log, version }) => { if (alive.current && version === generation.current) setPreview(log); } });
  useEffect(() => {
    if (!presetBuildLog || presetBuildLog.requestId === lastPresetId.current || item) return;
    lastPresetId.current = presetBuildLog.requestId;
    generation.current++;
    controller.current?.abort();
    const nextRun = String(presetBuildLog.run), nextJob = String(presetBuildLog.job);
    setOpen(true);
    setTask('build-diagnosis');
    setSource('gitea');
    setRun(nextRun);
    setJob(nextJob);
    setAnswer(null);
    setPreview(null);
    setFileError('');
    generate.reset();
    read.mutate({ source: 'gitea', run: nextRun, job: nextJob });
  }, [presetBuildLog, item]);
  const generate = useMutation({ retry: false, gcTime: 0, mutationFn: async ({ question, version }: { question: string; version: number }) => {
    let input: CollaborationQuestion;
    if (item && task === 'issue-analysis') input = { task, number: item.number, updatedAt: item.updatedAt, consent: true, question };
    else if (item && 'headSha' in item && (task === 'pr-summary' || task === 'pr-review')) input = { task, number: item.number, head: item.headSha, base: item.baseSha, consent: true, question };
    else if (task === 'build-diagnosis' && preview) input = source === 'manual'
      ? { task, source, log: preview.text, question, consent: true }
      : { task, source, run: Number(run), job: Number(job), logHash: preview.hash, question, consent: true };
    else throw new Error('请先读取并检查日志预览。');
    controller.current = new AbortController();
    const result = await request<CollaborationAnswer>(`${API}${root}/ai-collaboration`, controller.current.signal, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': me.csrfToken }, body: JSON.stringify(input) });
    return { result, version };
  }, onSuccess: ({ result, version }) => { if (alive.current && version === generation.current) setAnswer(result); },
    onError: (error, { version }) => {
      if (!alive.current || version !== generation.current) return;
      setAnswer(null);
      if (accessLost(error)) { setPreview(null); setRaw(''); setQuestion(''); }
      else if (task === 'build-diagnosis' && error instanceof ApiFailure && error.code === 'AI_CONTEXT_CHANGED') setPreview(null);
    }
  });
  const busy = generate.isPending || read.isPending;
  const canGenerate = available && !busy && (!!item || !!preview);
  const denied = accessLost(generate.error);
  const submitted = denied ? undefined : generate.variables;
  const error = generate.error instanceof TypeError ? '网络请求失败，请检查连接后重试。' : generate.error?.message;
  useEffect(() => {
    if (open && submitted && !answer && body.current) body.current.scrollTop = body.current.scrollHeight;
  }, [open, submitted, answer, generate.isPending]);
  function sourceLink(index: number) {
    const s = answer!.sources[index], label = s.kind === 'code' || s.kind === 'diff' ? `${s.path}:L${s.startLine}-L${s.endLine}` : s.kind === 'log' ? `日志:L${s.startLine}` : `${s.kind === 'issue' ? '讨论' : '评论'} #${s.number}`;
    const url = s.kind === 'code' ? `/repo/${repo.id}?${new URLSearchParams({ ref: s.commitSha!, path: s.path! })}#L${s.startLine}` : s.kind === 'diff' ? `/repo/${repo.id}/pulls/${item!.number}#pr-diff` : s.kind === 'log' ? '#build-log-preview' : `/repo/${repo.id}/${isPull ? 'pulls' : 'issues'}/${item!.number}`;
    return <li key={index}><Link to={url} onClick={() => { if (s.kind !== 'log' && window.matchMedia('(max-width: 1199px)').matches) setOpen(false); }}>{label}</Link></li>;
  }
  return <AssistantDock open={open} setOpen={setOpen} title="AI 协作助手" context={item ? (isPull ? "修改审核 #" : "讨论 #") + item.number : "构建日志"}><div className="ai-body" ref={body}>
    {available && <div className="ai-context"><code>{repo.owner}/{repo.name}</code>{item && <code>#{item.number}{'headSha' in item ? ` · ${item.headSha.slice(0, 8)}` : ''}</code>}</div>}
    {status.isPending && <p role="status" className="ai-note">正在检查 AI 配置…</p>}
    {status.error && <p role="alert" className="inline-error">无法读取 AI 配置。 <button className="text-link" onClick={() => status.refetch()}>重试配置</button></p>}
    {!status.error && status.data && !status.data.configured && <p className="ai-unavailable" role="status">AI 助手未配置</p>}
    {available && isPull && <div className="ai-suggestions" aria-label="分析任务">{(['pr-summary', 'pr-review'] as const).map(value => <button key={value} aria-pressed={task === value} disabled={busy} onClick={() => { if (task !== value) { reset(); setTask(value); } }}>{titles[value]}</button>)}</div>}
    {available && !item && <div className="ai-log-input">
      <label>日志来源<select value={source} disabled={busy} onChange={e => { reset(); setSource(e.target.value as 'manual' | 'gitea'); }}><option value="manual">手动提供</option><option value="gitea">Gitea Actions</option></select></label>
      {source === 'manual' ? <><label htmlFor="build-log">粘贴构建日志</label><textarea id="build-log" rows={4} value={raw} disabled={busy} onChange={e => { reset(); setRaw(e.target.value); }} placeholder="最多 128 KiB / 20000 行" /><label>或选择文本日志<input type="file" accept=".txt,.log,text/plain" disabled={busy} onChange={async e => {
        reset(); const file = e.target.files?.[0]; if (!file) return;
        if (file.size > 128 * 1024) { setFileError('日志不能超过 128 KiB。'); return; }
        const version = generation.current;
        try { const text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer()); if (alive.current && version === generation.current) setRaw(text); } catch { setFileError('请选择 UTF-8 文本日志。'); }
      }} /></label></> : <><p className="ai-note">使用 API 的 run.id / job.id，不是页面的运行序号。</p><label>构建运行 ID<input type="number" min="1" value={run} disabled={busy} onChange={e => { reset(); setRun(e.target.value); }} /></label><label>任务 ID<input type="number" min="1" value={job} disabled={busy} onChange={e => { reset(); setJob(e.target.value); }} /></label></>}
      <button className="button secondary small" disabled={busy || (source === 'manual' ? !raw.trim() : !run || !job)} onClick={() => { setPreview(null); setAnswer(null); generate.reset(); read.mutate(undefined); }}>读取日志预览</button>
      {read.error && <p role="alert" className="inline-error">{read.error.message}</p>}{fileError && <p role="alert">{fileError}</p>}
      {preview && <details open id="build-log-preview" className="ai-log-preview"><summary>脱敏预览 · {preview.totalLines} 行</summary><p className="ai-note">{preview.source === 'gitea' ? `Gitea · ${preview.commitSha?.slice(0, 12)} · ${preview.status}` : '手动来源未核验'}。请检查是否仍有敏感信息。</p><pre>{preview.text}</pre></details>}
    </div>}
    {available && <div className="ai-chat-log" role="log" aria-label="协作分析对话">
      {submitted ? <ol className="ai-chat-turns"><AssistantExchange
        prompt={<><strong>{titles[task]}</strong>{submitted.question && <span>{submitted.question}</span>}</>}
        answer={answer?.answer} answerClassName="ai-answer" pending={generate.isPending} error={error}
        retry={generate.isError && canGenerate ? () => generate.mutate(submitted) : undefined}
        details={answer && <section aria-label="协作分析结果"><p className="ai-note">{new Date(answer.generatedAt).toLocaleString('zh-CN')} · {answer.commitSha?.slice(0, 12) || '未绑定代码提交'}</p><details className="ai-sources"><summary>已提供的来源 · {answer.sources.length}</summary><p>来源已提供给模型，不代表每条结论已验证；Diff 行号对应完整统一 Diff。</p><ul>{answer.sources.map((_, i) => sourceLink(i))}</ul><p>上下文 SHA-256 <code>{answer.contextHash}</code></p></details>{answer.warnings.map(warning => <p key={warning} className="ai-coverage">{warning}</p>)}</section>} /></ol>
        : !denied && <p className="ai-chat-empty">{item ? '分析结果将在这里显示。' : '读取脱敏预览后，即可发送诊断请求。'}</p>}
    </div>}
    </div>{available && <form onSubmit={e => { e.preventDefault(); if (canGenerate) { setAnswer(null); generate.mutate({ question: question.trim(), version: generation.current }); } }}>
      <label htmlFor="collab-ai-question" className="ai-question-label">补充关注点（可选）</label><textarea id="collab-ai-question" rows={2} maxLength={2000} value={question} disabled={busy} onChange={e => setQuestion(e.target.value)} />
      <div className="ai-submit"><span id="collab-ai-send-note">{isPull ? '关注点、PR 内容及相关代码' : item ? '关注点、讨论及相关代码' : source === 'gitea' ? '关注点、脱敏日志和构建信息' : '关注点和脱敏日志'}将发送至 {status.data?.providerOrigin}。</span><button type="submit" className="button primary small" aria-describedby="collab-ai-send-note" disabled={!canGenerate}><Send size={14} aria-hidden="true" />{titles[task]}</button></div>
      {denied && <p role="alert" className="inline-error">{error}</p>}
    </form>}</AssistantDock>;
}

function accessLost(error: unknown) { return error instanceof ApiFailure && [401, 403, 404].includes(error.status); }
