import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { LoaderCircle, Send, Sparkles } from 'lucide-react';
import { Link } from 'react-router-dom';
import { AI_MAX_HISTORY_TURNS, AI_MAX_QUESTION_CHARS, type AiStatus, type AiTurn, type MeResponse } from '../shared/contracts';
import { API, ApiFailure, request } from './api';
import AssistantMarkdown from './AssistantMarkdown';
import './campus.css';

export default function HomeAssistant({ me }: { me: MeResponse }) {
  const [question, setQuestion] = useState(''), [turns, setTurns] = useState<AiTurn[]>([]), [consentFor, setConsentFor] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);
  const status = useQuery({ queryKey: ['ai-status', me.user!.id], queryFn: ({ signal }) => request<AiStatus>(`${API}/ai/status`, signal) });
  const provider = `${status.data?.providerOrigin || ''}:${status.data?.model || ''}`, available = status.data?.configured && !status.error;
  const send = useMutation({
    gcTime: 0,
    mutationFn: (text: string) => {
      abort.current = new AbortController();
      return request<{ answer: string }>(`${API}/assistant`, abort.current.signal, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': me.csrfToken }, body: JSON.stringify({ question: text, consent: true, history: turns.slice(-AI_MAX_HISTORY_TURNS).map(turn => ({ question: turn.question.slice(0, 500), answer: turn.answer.slice(0, 1500) })) }) });
    },
    onSuccess: (answer, text) => { setTurns(previous => [...previous, { question: text, answer: answer.answer }].slice(-5)); setQuestion(''); },
    onError: error => { if (error instanceof ApiFailure && error.status === 401) { setTurns([]); setConsentFor(null); } }
  });
  if (status.isPending) return <aside className="home-ai-availability" role="status">正在检查 AI 配置…</aside>;
  if (status.error) return <aside className="home-ai-availability" role="alert">AI 配置暂不可读取。<button className="text-link" onClick={() => status.refetch()}>重试配置</button></aside>;
  if (!status.data?.configured) return <aside className="home-ai-availability"><Sparkles size={15} aria-hidden="true" />当前环境未启用 AI 问答。<Link className="text-link" to="/help?topic=environments">查看环境说明</Link></aside>;
  return <details className="campus-panel home-assistant" open={expanded} onToggle={event => setExpanded(event.currentTarget.open)}><summary>AI 问答{send.isPending ? ' · 正在回答' : turns.length ? ` · ${turns.length} 轮对话` : ' · 按需展开'}</summary><section aria-labelledby="home-ai-title">
    <header className="campus-panel-heading"><div><span className="campus-kicker"><Sparkles size={16} />从一个问题开始</span><h2 id="home-ai-title">你好，今天想创造什么？</h2><p>直接提问，无需先创建或进入项目。这里不会读取你的任何仓库。</p></div>{turns.length > 0 && <button className="button secondary" disabled={send.isPending} onClick={() => { setTurns([]); setConsentFor(null); send.reset(); }}>清空对话</button>}</header>
    {turns.length > 0 && <ol className="home-ai-turns" aria-label="首页 AI 对话">{turns.map((turn, index) => <li key={index}><p className="home-ai-question"><strong>你</strong>{turn.question}</p><div className="home-ai-answer"><AssistantMarkdown>{turn.answer}</AssistantMarkdown></div></li>)}</ol>}
    <form onSubmit={event => { event.preventDefault(); if (available && consentFor === provider && question.trim() && !send.isPending) send.mutate(question.trim()); }}>
      <div className="campus-actions">{['帮我规划一个课程项目', '解释 Git 协作流程', '如何制作并发布静态网页'].map(text => <button type="button" key={text} className="button secondary small" disabled={!available || send.isPending} onClick={() => setQuestion(text)}>{text}</button>)}</div>
      <label className="campus-field">向 AI 提问<textarea value={question} maxLength={AI_MAX_QUESTION_CHARS} rows={3} placeholder="描述你的问题或想法…" disabled={!available || send.isPending} onChange={event => setQuestion(event.target.value)} /></label>
      {status.data?.configured && <p className="campus-muted">模型服务：{status.data.providerOrigin} · {status.data.model}</p>}
      <label className="campus-check"><input type="checkbox" checked={consentFor === provider} disabled={!available || send.isPending} onChange={event => setConsentFor(event.target.checked ? provider : null)} />我同意将问题和最近对话发送至{status.data?.providerOrigin || '管理员配置的模型服务'}，不会包含仓库内容。请勿输入密钥或敏感信息。</label>
      <div className="campus-actions"><button className="button primary" type="submit" disabled={!available || consentFor !== provider || !question.trim() || send.isPending}>{send.isPending ? <LoaderCircle size={16} className="spin" /> : <Send size={16} />}{send.isPending ? '正在回答…' : '发送问题'}</button><span className="campus-muted">{question.length}/{AI_MAX_QUESTION_CHARS} · AI 可能出错</span></div>
      {send.error && <p role="alert" className="inline-error">{send.error.message}</p>}
    </form>
    <p className="campus-muted">仅显示最近 5 轮，发送最近 3 轮的限长内容。离开首页后清空，不持久保存。需要分析项目代码？<Link to="/projects" className="text-link">进入项目使用项目助手</Link>。</p>
  </section></details>;
}
