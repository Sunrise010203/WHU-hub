import { Children, isValidElement, useEffect, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { useAppearance } from './Appearance';
import { API } from './api';
import './document-markdown.css';

function textOf(node: ReactNode): string { return Children.toArray(node).map(item => typeof item === 'string' || typeof item === 'number' ? String(item) : isValidElement<{ children?: ReactNode }>(item) ? textOf(item.props.children) : '').join(''); }
function DocumentCode({ children, className }: { children?: ReactNode; className?: string }) {
  const text = String(children ?? ''), language = className?.match(/language-([\w-]+)/)?.[1], { resolved } = useAppearance();
  const [tokens, setTokens] = useState<Array<Array<{ content: string; color?: string }>> | null>(null);
  useEffect(() => { let active = true; setTokens(null); if (language && text.length < 100_000) void import('shiki').then(async ({ codeToTokens, bundledLanguages }) => codeToTokens(text, { lang: language in bundledLanguages ? language as keyof typeof bundledLanguages : 'text', theme: resolved === 'dark' ? 'github-dark' : 'github-light' })).then(value => { if (active) setTokens(value.tokens); }).catch(() => {}); return () => { active = false; }; }, [text, language, resolved]);
  return <code className={className}>{tokens ? tokens.map((line, index) => <span key={index}>{line.map((token, n) => <span key={n} style={{ color: token.color }}>{token.content}</span>)}{index < tokens.length - 1 ? '\n' : ''}</span>) : children}</code>;
}
function DocumentImage({ src, alt }: { src: string; alt?: string }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  return failed ? <span className="document-image-note">图片暂不可用{alt ? `：${alt}` : ''}</span> : <img src={src} alt={alt || ''} loading="lazy" onError={() => setFailed(true)} />;
}
export default function DocumentMarkdown({ text, repoId, commit, path }: { text: string; repoId: string; commit: string; path: string }) {
  const [params] = useSearchParams();
  const view = params.get('view');
  const local = (href: string) => {
    try { const url = new URL(href, `https://repository.invalid/${path}`); if (url.origin !== 'https://repository.invalid') return null; const name = decodeURIComponent(url.pathname.slice(1)); return name && !/[\\\x00-\x1f]/.test(name) ? { path: name, hash: url.hash } : null; } catch { return null; }
  };
  const headings = new Map<string, number>();
  const heading = (children: ReactNode) => { const base = textOf(children).toLowerCase().trim().replace(/[^\p{L}\p{N}\s_-]/gu, '').replace(/\s+/g, '-') || 'section', count = headings.get(base) || 0; headings.set(base, count + 1); return count ? `${base}-${count}` : base; };
  return <ReactMarkdown remarkPlugins={[remarkGfm]} skipHtml components={{
    h1: ({ children }) => <h1 id={heading(children)}>{children}</h1>, h2: ({ children }) => <h2 id={heading(children)}>{children}</h2>, h3: ({ children }) => <h3 id={heading(children)}>{children}</h3>,
    a: ({ href, children }) => {
      if (!href) return <>{children}</>;
      if (href.startsWith('#')) return <a href={href}>{children}</a>;
      if (/^https?:\/\//i.test(href)) { try { const url = new URL(href); if (!url.username && !url.password) return <a href={url.href} target="_blank" rel="noopener noreferrer">{children}</a>; } catch {} return <>{children}</>; }
      const target = local(href); return target ? <Link to={`/repo/${repoId}?${new URLSearchParams({ ref: commit, path: target.path, ...(view === 'documents' || view === 'code' ? { view } : {}) })}${target.hash}`}>{children}</Link> : <>{children}</>;
    },
    img: ({ src, alt }) => {
      const target = typeof src === 'string' ? local(src) : null;
      return target ? <DocumentImage src={`${API}/repos/${repoId}/image?${new URLSearchParams({ commit, path: target.path })}`} alt={alt} /> : <span className="document-image-note">外部图片未自动加载{alt ? `：${alt}` : ''}</span>;
    },
    pre: ({ children }) => <pre tabIndex={0}>{children}</pre>, code: DocumentCode,
    table: ({ children }) => <div className="document-table" tabIndex={0} role="region" aria-label="文档表格"><table>{children}</table></div>,
  }}>{text}</ReactMarkdown>;
}
