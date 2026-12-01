import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { ChevronDown, Send } from 'lucide-react';
import { AI_MAX_HISTORY_TURNS, AI_MAX_QUESTION_CHARS, type AiStatus, type AiTurn, type MeResponse } from '../shared/contracts';
import { API, ApiFailure, request } from './api';
import { AssistantExchange, AssistantMark } from './AssistantChat';
import './campus.css';

type ChatTurn = AiTurn & { id: number };

export default function HomeAssistant({ me }: { me: MeResponse }) {
  const [question, setQuestion] = useState(''), [turns, setTurns] = useState<ChatTurn[]>([]);
  const [expanded, setExpanded] = useState(false);
  const sequence = useRef(0), timeline = useRef<HTMLDivElement>(null);
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);
  const status = useQuery({ queryKey: ['ai-status', me.user!.id], queryFn: ({ signal }) => request<AiStatus>(`${API}/ai/status`, signal) });
  const available = status.data?.configured === true && !status.error;
  const send = useMutation({
    gcTime: 0,
    mutationFn: ({ text }: { id: number; text: string }) => {
      abort.current = new AbortController();
      return request<{ answer: string }>(`${API}/assistant`, abort.current.signal, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': me.csrfToken }, body: JSON.stringify({ question: text, consent: true, history: turns.slice(-AI_MAX_HISTORY_TURNS).map(turn => ({ question: turn.question.slice(0, 500), answer: turn.answer.slice(0, 1500) })) }) });
    },
    onSuccess: (answer, { id, text }) => setTurns(previous => [...previous, { id, question: text, answer: answer.answer }].slice(-5)),
    onError: error => { if (error instanceof ApiFailure && error.status === 401) setTurns([]); }
  });
  const loggedOut = send.error instanceof ApiFailure && send.error.status === 401;
  const submitted = !loggedOut && (send.isPending || send.isError) ? send.variables : undefined;
  const messages: { id: number; question: string; answer?: string }[] = submitted && !turns.some(turn => turn.id === submitted.id)
    ? [...turns, { id: submitted.id, question: submitted.text }] : turns;
  useEffect(() => {
    if (expanded && timeline.current) timeline.current.scrollTop = timeline.current.scrollHeight;
  }, [expanded, turns, submitted, send.isPending]);
  if (status.isPending) return <aside className="home-ai-availability" role="status">正在检查 AI 配置…</aside>;
  if (status.error) return <aside className="home-ai-availability" role="alert">AI 配置暂不可读取。<button className="text-link" onClick={() => status.refetch()}>重试配置</button></aside>;
  if (!status.data?.configured) return <aside className="home-ai-availability" role="status">AI 助手未配置</aside>;
  return <details className="campus-panel home-assistant" open={expanded} onToggle={event => setExpanded(event.currentTarget.open)}>
    <summary className="home-ai-summary"><AssistantMark size={17} />AI 问答<ChevronDown className="home-ai-chevron" size={16} aria-hidden="true" /></summary>
    <section aria-label="首页 AI 问答">
      <div className="home-ai-timeline" ref={timeline} role="log" aria-label="对话消息">
        {messages.length === 0 ? <p className="home-ai-empty">有什么想问的？</p> :
          <ol className="ai-chat-turns" aria-label="首页 AI 对话">{messages.map(turn => <AssistantExchange key={turn.id}
            prompt={<span>{turn.question}</span>} answer={turn.answer} answerClassName="home-ai-answer" pending={send.isPending} error={send.error?.message}
            retry={available && submitted && !send.isPending ? () => send.mutate(submitted) : undefined} />)}</ol>}
      </div>
      <form className="home-ai-composer" onSubmit={event => {
        event.preventDefault();
        const text = question.trim();
        if (!available || !text || send.isPending) return;
        setQuestion('');
        send.mutate({ id: ++sequence.current, text });
      }}>
        <label className="campus-field"><span className="visually-hidden">向 AI 提问</span><textarea value={question} maxLength={AI_MAX_QUESTION_CHARS} rows={2} placeholder="输入你的问题…" disabled={send.isPending} onChange={event => setQuestion(event.target.value)} /></label>
        <div className="home-ai-composer-bar">
          <p id="home-ai-send-note" className="campus-muted">问题和近期对话将发送至 {status.data.providerOrigin}（不含仓库内容）。请勿输入密钥。</p>
          <div className="home-ai-actions">
            {messages.length > 0 && <button type="button" className="text-link" disabled={send.isPending} onClick={() => { setTurns([]); send.reset(); }}>清空对话</button>}
            <button className="button primary" type="submit" aria-describedby="home-ai-send-note" disabled={!available || !question.trim() || send.isPending}><Send size={16} aria-hidden="true" />发送问题</button>
          </div>
        </div>
        {loggedOut && <p role="alert" className="inline-error">{send.error?.message}</p>}
      </form>
    </section>
  </details>;
}
