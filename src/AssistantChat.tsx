import type { ReactNode } from 'react';
import { Sparkles } from 'lucide-react';
import AssistantMarkdown from './AssistantMarkdown';
import './assistant-chat.css';

export function AssistantMark({ size = 14 }: { size?: number }) {
  return <span className="ai-chat-mark" aria-hidden="true"><Sparkles size={size} /></span>;
}

export function AssistantExchange({ prompt, answer, pending, error, retry, details, answerClassName }: {
  prompt: ReactNode;
  answer?: string;
  pending?: boolean;
  error?: string;
  retry?: () => void;
  details?: ReactNode;
  answerClassName: string;
}) {
  return <li className="ai-chat-turn">
    <p className="ai-chat-prompt"><span className="visually-hidden">你：</span>{prompt}</p>
    <div className="ai-chat-reply">
      <AssistantMark />
      <div className="ai-chat-content">
        {answer !== undefined ? <><span className="visually-hidden">AI：</span><div className={`ai-chat-bubble ${answerClassName}`}><AssistantMarkdown>{answer}</AssistantMarkdown></div>{details}</>
          : pending ? <div className="ai-chat-bubble ai-chat-thinking" role="status">正在思考<span className="ai-chat-dots" aria-hidden="true"><i /><i /><i /></span></div>
          : <div className="ai-chat-bubble ai-chat-error"><p role="alert">{error}</p>{retry && <button type="button" className="text-link" onClick={retry}>重试</button>}</div>}
      </div>
    </div>
  </li>;
}
