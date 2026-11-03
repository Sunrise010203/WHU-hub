import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import { LoaderCircle, MessageSquare, Send, ShieldCheck, X } from 'lucide-react';
import { AI_MAX_FILE_BYTES, AI_MAX_QUESTION_CHARS, type AiAnswer, type AiStatus, type FileResponse, type MeResponse } from '../shared/contracts';
import './assistant.css';
import AssistantMarkdown from './AssistantMarkdown';

export default function FileAssistant({ repoId, file, me }: { repoId: string; file: FileResponse; me: MeResponse }) {
  const [open, setOpen] = useState(false), [question, setQuestion] = useState(''), [consentFor, setConsentFor] = useState<string | null>(null);
  const [turns, setTurns] = useState<Array<{ question: string; answer: string }>>([]);
  const controller = useRef<AbortController | null>(null);
  const trigger = useRef<HTMLButtonElement>(null), panel = useRef<HTMLElement>(null), close = useRef<HTMLButtonElement>(null);
  const messages = useRef<HTMLDivElement>(null);
  const [targets, setTargets] = useState<{ launcher: HTMLElement; panel: HTMLElement } | null>(null);
  const [mobile, setMobile] = useState(() => window.matchMedia('(max-width: 1199px)').matches);
  useEffect(() => { if (messages.current) messages.current.scrollTop = messages.current.scrollHeight; }, [turns, open]);
  useEffect(() => {
    const launcher = document.getElementById('file-assistant-launcher'), panel = document.getElementById('file-assistant-panel');
    if (launcher && panel) setTargets({ launcher, panel });
    const media = window.matchMedia('(max-width: 1199px)');
    const update = () => setMobile(media.matches);
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  useEffect(() => {
    if (!open || !targets) return;
    const background = mobile ? Array.from(document.querySelectorAll<HTMLElement>('.main-shell, .sidebar, .mobile-header')) : [];
    const previousInert = background.map(element => element.inert);
    const overflow = document.body.style.overflow;
    background.forEach(element => { element.inert = true; });
    if (mobile) document.body.style.overflow = 'hidden';
    close.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (!mobile && !panel.current?.contains(document.activeElement)) return;
      if (event.key === 'Escape') { event.preventDefault(); setOpen(false); }
      if (mobile && event.key === 'Tab') {
        const items = Array.from(panel.current!.querySelectorAll<HTMLElement>('button:not(:disabled), a[href], textarea:not(:disabled), input:not(:disabled), [tabindex="0"]'));
        const first = items[0], last = items[items.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      background.forEach((element, index) => { element.inert = previousInert[index]; });
      if (mobile) document.body.style.overflow = overflow;
      trigger.current?.focus();
    };
  }, [open, mobile, targets]);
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
  const unsupported = file.binary || file.truncated || file.content === null;
  const tooLarge = useMemo(() => file.size > AI_MAX_FILE_BYTES || new TextEncoder().encode(file.content || '').byteLength > AI_MAX_FILE_BYTES, [file.size, file.content]);
  const available = status.data?.configured === true && !status.error && !unsupported && !tooLarge;
  const send = useMutation({
    gcTime: 0,
    mutationFn: async (text: string): Promise<AiAnswer> => {
      controller.current = new AbortController();
      const response = await fetch(`/api/portal/v1/repos/${repoId}/assistant`, {
        method: 'POST', credentials: 'same-origin', signal: controller.current.signal,
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': me.csrfToken },
        body: JSON.stringify({ commit: file.commitSha, path: file.path, question: text, consent: true })
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) {
        if ([401, 404].includes(response.status)) { setTurns([]); setConsentFor(null); }
        throw new Error(data?.error?.message || '暂时无法获取回答，请稍后重试。');
      }
      return data;
    },
    onSuccess: (data, text) => { setTurns(previous => [...previous, { question: text, answer: data.answer }].slice(-5)); setQuestion(''); }
  });
  if (!targets) return null;
  return <>{createPortal(<button ref={trigger} className="ai-launcher" aria-label="打开 AI 文件助手" aria-expanded={open} aria-controls="ai-file-panel" onClick={() => setOpen(value => !value)}><MessageSquare size={16} /><span>AI 助手</span></button>, targets.launcher)}
    {open && createPortal(<>{mobile && <div className="ai-backdrop" onClick={() => setOpen(false)} aria-hidden="true" />}
    <aside ref={panel} id="ai-file-panel" className="ai-assistant" role={mobile ? 'dialog' : 'complementary'} aria-modal={mobile ? true : undefined} aria-label="AI 文件助手">
    <header className="ai-header"><span className="ai-title"><MessageSquare size={17} /><span>AI 文件助手</span><span className="ai-readonly"><ShieldCheck size={12} />只读</span></span><button ref={close} type="button" className="icon-button" aria-label="关闭 AI 文件助手" onClick={() => setOpen(false)}><X size={17} /></button></header>
    <div className="ai-body" ref={messages}>
      <p className="ai-intro">围绕当前文件提问，让代码更容易理解。不会执行代码或修改项目。</p>
      <div className="ai-context"><span>当前上下文</span><code>{file.path}</code><code title={file.commitSha}>@{file.commitSha.slice(0, 8)}</code></div>
      {status.isPending && <p role="status" className="ai-note">正在检查模型配置…</p>}
      {status.error && <p role="alert" className="inline-error">无法读取 AI 配置，请重试。 <button className="text-link" onClick={() => status.refetch()}>重试配置</button></p>}
      {status.data && !status.data.configured && <div className="ai-unavailable"><strong>AI 助手尚未配置</strong><p>请管理员按运行说明设置 AI_BASE_URL、AI_MODEL 和 AI_API_KEY 后重启服务。当前不会发送代码或生成示例回答。</p></div>}
      {status.data?.configured && <p className="ai-provider">模型服务 <strong>{status.data.providerOrigin}</strong><span>{status.data.model}</span></p>}
      {unsupported ? <p className="ai-note">仅支持完整的文本文件，不发送二进制或已截断的文件。</p> : tooLarge && <p className="ai-note">当前文件超过 32 KiB，暂不发送给模型服务。不会自动截取部分内容。</p>}
      {turns.length > 0 && <ol className="ai-turns" aria-label="当前文件问答">{turns.map((turn, index) => <li key={index}><p className="ai-question"><strong>你的问题</strong>{turn.question}</p><div className="ai-answer"><AssistantMarkdown>{turn.answer}</AssistantMarkdown></div></li>)}</ol>}
    </div>
      <form onSubmit={event => { event.preventDefault(); if (available && consent && question.trim() && !send.isPending) send.mutate(question.trim()); }}>
        <div className="ai-suggestions">{['解释这段代码', '检查潜在问题', '给出改进建议'].map(text => <button key={text} type="button" disabled={!available || send.isPending} onClick={() => setQuestion(text)}>{text}</button>)}</div>
        <label className="ai-question-label" htmlFor="ai-question">向 AI 提问</label>
        <textarea id="ai-question" value={question} maxLength={AI_MAX_QUESTION_CHARS} rows={3} placeholder="例如：这个文件负责什么？有哪些需要注意的地方？" disabled={!available || send.isPending} onChange={event => setQuestion(event.target.value)} />
        <label className="ai-consent"><input type="checkbox" checked={consent} disabled={!available || send.isPending} onChange={event => setConsentFor(event.target.checked ? providerKey : null)} /><span>我同意将问题和当前文件内容发送至{status.data?.providerOrigin || '管理员配置的模型服务'}。请先检查敏感信息，发送后无法撤回。</span></label>
        <div className="ai-submit"><span>{question.length}/{AI_MAX_QUESTION_CHARS}</span><button type="submit" className="button primary small" disabled={!available || !consent || !question.trim() || send.isPending}>{send.isPending ? <><LoaderCircle className="spin" size={14} />正在回答…</> : <><Send size={14} />发送问题</>}</button></div>
        {send.error && <p role="alert" className="inline-error">{send.error instanceof TypeError ? '网络请求失败，请检查连接后重试。' : send.error.message}</p>}
        {send.isPending && <p role="status" className="ai-note">正在分析当前文件，请稍候…</p>}
      </form>
      <p className="ai-disclaimer">每次仅发送当前问题与该文件，不包含历史问答。最近 5 条问答仅在本页显示，切换文件或版本后清空。AI 可能出错，建议需自行核实。</p>
    </aside></>, targets.panel)}</>;
}
