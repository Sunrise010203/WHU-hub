import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

export default function AssistantMarkdown({ children }: { children: string }) {
  return <ReactMarkdown remarkPlugins={[remarkGfm]} skipHtml components={{
    a: ({ href, children }) => /^https?:\/\//i.test(href || '')
      ? <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>
      : <>{children}</>,
    img: ({ alt }) => <span className="ai-image-placeholder">[图片未加载{alt ? `：${alt}` : ''}]</span>,
    table: ({ children }) => <div className="ai-table-scroll" tabIndex={0} role="region" aria-label="回答中的表格"><table>{children}</table></div>
  }}>{children}</ReactMarkdown>;
}
