import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Send } from 'lucide-react';
import { AI_MAX_HISTORY_TURNS, AI_MAX_QUESTION_CHARS, type AiAnswer, type AiStatus, type AiTurn, type MeResponse } from '../shared/contracts';
import './assistant.css';
import AssistantDock from './AssistantDock';
import { AssistantExchange } from './AssistantChat';
import { API, ApiFailure, request } from './api';

type Submission = { id: number; text: string; path: string; commit: string };
type ProjectTurn = AiTurn & Pick<AiAnswer, 'sources' | 'context' | 'commitSha' | 'branchCoverage'> & { id: number };

export default function FileAssistant({ repoId, repoName, commit, currentPath, me }: { repoId: string; repoName: string; commit: string; currentPath: string; me: MeResponse }) {
  const [open, setOpen] = useState(false), [question, setQuestion] = useState('');
  const [turns, setTurns] = useState<ProjectTurn[]>([]);
  const controller = useRef<AbortController | null>(null);
  const messages = useRef<HTMLDivElement>(null), sequence = useRef(0);
  useEffect(() => () => controller.current?.abort(), []);
  const status = useQuery({
    queryKey: ['ai-status', me.user!.id], enabled: open,
    queryFn: async ({ signal }): Promise<AiStatus> => {
      const response = await fetch('/api/portal/v1/ai/status', { signal, credentials: 'same-origin' });
      if (!response.ok) throw new Error('无法读取 AI 配置，请重试。');
      return response.json();
    }
  });
  const available = !!commit && status.data?.configured === true && !status.error;
  const send = useMutation({
    gcTime: 0,
    mutationFn: ({ text, path, commit }: Submission) => {
      controller.current = new AbortController();
      return request<AiAnswer>(`${API}/repos/${repoId}/assistant`, controller.current.signal, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': me.csrfToken },
        body: JSON.stringify({ commit, path, question: text, consent: true,
          history: turns.slice(-AI_MAX_HISTORY_TURNS).map(turn => ({ question: turn.question.slice(0, 500), answer: turn.answer.slice(0, 1500) })) })
      });
    },
    onSuccess: (data, { id, text }) => setTurns(previous => [...previous, { id, question: text, answer: data.answer, sources: data.sources, context: data.context, commitSha: data.commitSha, branchCoverage: data.branchCoverage }].slice(-5)),
    onError: error => { if (accessLost(error)) { setTurns([]); setQuestion(''); } }
  });
  const denied = accessLost(send.error);
  const submitted = !denied && (send.isPending || send.isError) ? send.variables : undefined;
  const error = send.error instanceof TypeError ? '网络请求失败，请检查连接后重试。' : send.error?.message;
  useEffect(() => { if (open && messages.current) messages.current.scrollTop = messages.current.scrollHeight; }, [turns, open, submitted, send.isPending]);
  return <AssistantDock open={open} setOpen={setOpen} title="AI 项目助手" context={currentPath ? '当前文件 · ' + currentPath : '当前项目 · ' + repoName}>
    <div className="ai-body" ref={messages}>
      {available && <div className="ai-context"><code>{repoName}</code><code title={commit}>当前页面 @{commit.slice(0, 8)}</code><span>跨分支检索</span>{currentPath && <code>{currentPath}</code>}</div>}
      {status.isPending && <p role="status" className="ai-note">正在检查 AI 配置…</p>}
      {status.error && <p role="alert" className="inline-error">无法读取 AI 配置。 <button className="text-link" onClick={() => status.refetch()}>重试配置</button></p>}
      {!status.error && status.data && !status.data.configured && <p className="ai-unavailable" role="status">AI 助手未配置</p>}
      {available && <div className="ai-chat-log" role="log" aria-label="当前项目问答">
        {turns.length === 0 && !submitted && !denied && <p className="ai-chat-empty">想了解项目的什么？</p>}
        <ol className="ai-chat-turns" aria-label="项目对话消息">{turns.map(turn => <AssistantExchange key={turn.id} prompt={<span>{turn.question}</span>} answer={turn.answer} answerClassName="ai-answer" details={<>
        <details className="ai-sources"><summary>参考片段 · {turn.sources.length} 个文件</summary><p>以下代码片段已提供给模型，不代表模型每条结论都已验证。</p><ul>{turn.sources.map(source => {
          const ref = source.commitSha || turn.commitSha, branch = source.branches?.[0];
          return <li key={`${ref}:${source.path}:${source.startLine}`}><Link to={`/repo/${repoId}?${new URLSearchParams({ ref, path: source.path, ...(branch ? { branch } : {}) })}#L${source.startLine}`} onClick={() => { if (window.matchMedia('(max-width: 1199px)').matches) setOpen(false); }}>{branch && `${branch} · `}{source.path}:L{source.startLine}-L{source.endLine}</Link></li>;
        })}</ul>
          <p>{turn.branchCoverage && `分支 ${turn.branchCoverage.searched}/${turn.branchCoverage.listed} · `}清单 {turn.context.listedFiles} · 扫描 {turn.context.scannedFiles} · 排除 {turn.context.excludedFiles} · 省略 {turn.context.omittedFiles}</p>
        </details>{turn.context.limited && <p className="ai-coverage" role="note">检索范围有限：{turn.context.reasons.join('；')}。不能视为全项目完整审计。</p>}
        </>} />)}
        {submitted && !turns.some(turn => turn.id === submitted.id) && <AssistantExchange key={submitted.id} prompt={<span>{submitted.text}</span>} answerClassName="ai-answer"
          pending={send.isPending} error={error} retry={send.isError ? () => send.mutate(submitted) : undefined} />}</ol>
      </div>}
    </div>
      {available && <form onSubmit={event => {
        event.preventDefault();
        const text = question.trim();
        if (!available || !text || send.isPending) return;
        setQuestion('');
        send.mutate({ id: ++sequence.current, text, path: currentPath, commit });
      }}>
        <label className="ai-question-label" htmlFor="ai-question">向 AI 提问</label>
        <textarea id="ai-question" value={question} maxLength={AI_MAX_QUESTION_CHARS} rows={2} placeholder="想了解项目的什么？" disabled={send.isPending} onChange={event => setQuestion(event.target.value)} />
        <div className="ai-submit"><span id="file-ai-send-note">问题、近期对话和各分支相关代码将发送至 {status.data?.providerOrigin}。</span><button type="submit" className="button primary small" aria-describedby="file-ai-send-note" disabled={!question.trim() || send.isPending}><Send size={14} aria-hidden="true" />发送问题</button></div>
        {denied && <p role="alert" className="inline-error">{error}</p>}
      </form>}
    </AssistantDock>;
}

function accessLost(error: unknown) { return error instanceof ApiFailure && [401, 403, 404].includes(error.status); }
