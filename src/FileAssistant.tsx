import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import { LoaderCircle, Send } from 'lucide-react';
import { AI_MAX_HISTORY_TURNS, AI_MAX_QUESTION_CHARS, type AiAnswer, type AiStatus, type AiTurn, type MeResponse } from '../shared/contracts';
import './assistant.css';
import AssistantDock from './AssistantDock';
import AssistantMarkdown from './AssistantMarkdown';

export default function FileAssistant({ repoId, repoName, commit, currentPath, me }: { repoId: string; repoName: string; commit: string; currentPath: string; me: MeResponse }) {
  const [open, setOpen] = useState(false), [question, setQuestion] = useState(''), [consentFor, setConsentFor] = useState<string | null>(null);
  const [turns, setTurns] = useState<Array<AiTurn & Pick<AiAnswer, 'sources' | 'context'>>>([]);
  const controller = useRef<AbortController | null>(null);
  const messages = useRef<HTMLDivElement>(null);
  useEffect(() => { if (messages.current) messages.current.scrollTop = messages.current.scrollHeight; }, [turns, open]);
  useEffect(() => () => controller.current?.abort(), []);
  const status = useQuery({
    queryKey: ['ai-status', me.user!.id], enabled: open,
    queryFn: async ({ signal }): Promise<AiStatus> => {
      const response = await fetch('/api/portal/v1/ai/status', { signal, credentials: 'same-origin' });
      if (!response.ok) throw new Error('无法读取 AI 配置，请重试。');
      return response.json();
    }
  });
  const providerKey = `${status.data?.providerOrigin || ''}:${status.data?.model || ''}`;
  const consent = consentFor === providerKey;
  const available = status.data?.configured === true && !status.error;
  const send = useMutation({
    gcTime: 0,
    mutationFn: async (text: string): Promise<AiAnswer> => {
      controller.current = new AbortController();
      const response = await fetch(`/api/portal/v1/repos/${repoId}/assistant`, {
        method: 'POST', credentials: 'same-origin', signal: controller.current.signal,
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': me.csrfToken },
        body: JSON.stringify({ commit, path: currentPath, question: text, consent: true,
          history: turns.slice(-AI_MAX_HISTORY_TURNS).map(turn => ({ question: turn.question.slice(0, 500), answer: turn.answer.slice(0, 1500) })) })
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) {
        if ([401, 404].includes(response.status)) { setTurns([]); setConsentFor(null); }
        throw new Error(data?.error?.message || '暂时无法获取回答，请稍后重试。');
      }
      return data;
    },
    onSuccess: (data, text) => { setTurns(previous => [...previous, { question: text, answer: data.answer, sources: data.sources, context: data.context }].slice(-5)); setQuestion(''); }
  });
  return <AssistantDock open={open} setOpen={setOpen} title="AI 项目助手">
    <div className="ai-body" ref={messages}>
      <p className="ai-intro">在当前项目中检索相关代码，结合多个文件回答。不会执行代码或修改项目。</p>
      <div className="ai-context"><span>项目范围</span><code>{repoName}</code><code title={commit}>@{commit.slice(0, 8)}</code>{currentPath && <><span>阅读位置</span><code>{currentPath}</code></>}</div>
      {status.isPending && <p role="status" className="ai-note">正在检查模型配置…</p>}
      {status.error && <p role="alert" className="inline-error">无法读取 AI 配置，请重试。 <button className="text-link" onClick={() => status.refetch()}>重试配置</button></p>}
      {status.data && !status.data.configured && <div className="ai-unavailable"><strong>AI 助手尚未配置</strong><p>请管理员按运行说明设置 AI_BASE_URL、AI_MODEL 和 AI_API_KEY 后重启服务。当前不会发送代码或生成示例回答。</p></div>}
      {status.data?.configured && <p className="ai-provider">模型服务 <strong>{status.data.providerOrigin}</strong><span>{status.data.model}</span></p>}
      {turns.length > 0 && <ol className="ai-turns" aria-label="当前项目问答">{turns.map((turn, index) => <li key={index}><p className="ai-question"><strong>你的问题</strong>{turn.question}</p><div className="ai-answer"><AssistantMarkdown>{turn.answer}</AssistantMarkdown></div>
        <details className="ai-sources"><summary>参考片段 · {turn.sources.length} 个文件</summary><p>以下代码片段已提供给模型，不代表模型每条结论都已验证。</p><ul>{turn.sources.map(source => <li key={`${source.path}:${source.startLine}`}><Link to={`/repo/${repoId}?${new URLSearchParams({ ref: commit, path: source.path })}#L${source.startLine}`} onClick={() => { if (window.matchMedia('(max-width: 1199px)').matches) setOpen(false); }}>{source.path}:L{source.startLine}-L{source.endLine}</Link></li>)}</ul>
          <p>清单 {turn.context.listedFiles} · 扫描 {turn.context.scannedFiles} · 排除 {turn.context.excludedFiles} · 省略 {turn.context.omittedFiles}</p>
        </details>{turn.context.limited && <p className="ai-coverage" role="note">检索范围有限：{turn.context.reasons.join('；')}。不能视为全项目完整审计。</p>}
      </li>)}</ol>}
    </div>
      <form onSubmit={event => { event.preventDefault(); if (available && consent && question.trim() && !send.isPending) send.mutate(question.trim()); }}>
        <div className="ai-suggestions">{['解释项目架构', '分析跨文件调用', '检查潜在问题'].map(text => <button key={text} type="button" disabled={!available || send.isPending} onClick={() => setQuestion(text)}>{text}</button>)}</div>
        <label className="ai-question-label" htmlFor="ai-question">向 AI 提问</label>
        <textarea id="ai-question" value={question} maxLength={AI_MAX_QUESTION_CHARS} rows={3} placeholder="例如：项目有哪些模块？这个函数在哪些文件中被调用？" disabled={!available || send.isPending} onChange={event => setQuestion(event.target.value)} />
        <label className="ai-consent"><input type="checkbox" checked={consent} disabled={!available || send.isPending} onChange={event => setConsentFor(event.target.checked ? providerKey : null)} /><span>我同意将问题、最近对话与项目相关代码发送至{status.data?.providerOrigin || '管理员配置的模型服务'}。默认排除密钥等文件，但仍需人工检查敏感信息，发送后无法撤回。</span></label>
        <div className="ai-submit"><span>{question.length}/{AI_MAX_QUESTION_CHARS}</span><button type="submit" className="button primary small" disabled={!available || !consent || !question.trim() || send.isPending}>{send.isPending ? <><LoaderCircle className="spin" size={14} />正在回答…</> : <><Send size={14} />发送问题</>}</button></div>
        {send.error && <p role="alert" className="inline-error">{send.error instanceof TypeError ? '网络请求失败，请检查连接后重试。' : send.error.message}</p>}
        {send.isPending && <p role="status" className="ai-note">正在检索项目并分析相关文件，请稍候…</p>}
      </form>
      <p className="ai-disclaimer">按问题有界检索，不保证读完所有文件。显示最近 5 轮，发送最近 3 轮的限长内容。切换文件保留对话，切换项目或版本后清空。AI 可能出错。</p>
    </AssistantDock>;
}
