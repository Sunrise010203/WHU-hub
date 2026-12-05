import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { documentKind, documentPdfPreview, downloadOnlyDocument } from './document-types';
import { ArrowDownToLine, Check, ChevronDown, ChevronUp, Clipboard, FileCode2, Pencil, Search, WrapText, X } from 'lucide-react';
import type { FileResponse } from '../shared/contracts';
import { codeLanguage, highlightCode } from './code-highlighting';
import { useAppearance } from './Appearance';
import DocumentMarkdown from './DocumentMarkdown';
import OnlineFileEditor, { type FileEditTarget } from './OnlineFileEditor';
import FileBlamePanel from './FileBlamePanel';
import { WEB_FILE_BYTES } from '../shared/web-edit';
import { MAX_OFFICE_EDIT_BYTES } from '../shared/version-lifecycle';

const OfficeReading = lazy(() => import('./OfficeReading'));

const sizeLabel = (size: number) => size < 1024 ? `${size} B` : size < 1024 * 1024 ? `${(size / 1024).toFixed(1)} KB` : `${(size / 1024 / 1024).toFixed(1)} MB`;

function Highlight({ text, query }: { text: string; query: string }) {
  if (!query) return <>{text || ' '}</>;
  const parts = []; let start = 0; let index;
  const lower = text.toLowerCase(), needle = query.toLowerCase();
  while ((index = lower.indexOf(needle, start)) !== -1) {
    parts.push(text.slice(start, index), <mark key={index}>{text.slice(index, index + query.length)}</mark>);
    start = index + query.length;
  }
  parts.push(text.slice(start));
  return <>{parts}</>;
}

export default function FileViewer({ file, compact = false, compareUrl, editTarget, blameAccount, documentTools, officeReader = false }: {
  file: FileResponse; compact?: boolean; compareUrl?: string; editTarget?: FileEditTarget; blameAccount?: string; documentTools?: ReactNode; officeReader?: boolean;
}) {
  const location = useLocation(), navigate = useNavigate();
  const { id = '' } = useParams();
  const { resolved: theme } = useAppearance();
  const [tokens, setTokens] = useState<Array<Array<{ content: string; color?: string }>> | null>(null);
  const [copied, setCopied] = useState(false), [copyFailed, setCopyFailed] = useState(false);
  const [query, setQuery] = useState(''), [matchIndex, setMatchIndex] = useState(0);
  const [lineInput, setLineInput] = useState(''), [lineError, setLineError] = useState('');
  const [wrap, setWrap] = useState(false);
  const [editing, setEditing] = useState(false);
  const [blame, setBlame] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null), searchRef = useRef<HTMLInputElement>(null), lineRef = useRef<HTMLInputElement>(null);
  const text = file.content || '', binaryDocument = compact && downloadOnlyDocument(file.path);
  const grammar = codeLanguage(file.language, file.path);
  const preview = file.content !== null && !file.binary && !file.truncated && !binaryDocument;
  const canBlame = !!blameAccount && !!id && !compact && preview && file.size <= 65536;
  const showBlame = canBlame && blame;
  const markdown = /\.(md|markdown)$/i.test(file.name), [view, setView] = useState('preview');
  const showDocument = markdown && preview && (compact || view === 'preview' && !/^#L\d+$/.test(location.hash));
  const editable = !!editTarget && preview && !compact && file.size <= WEB_FILE_BYTES;
  const simple = compact;
  const showPreview = () => { setBlame(false); setView('preview'); if (location.hash) navigate({ pathname: location.pathname, search: location.search, hash: '' }, { replace: true }); };
  const storageKey = `code-scroll:${file.commitSha}:${file.path}`;
  const lines = useMemo(() => text.split('\n'), [text]);
  const matches = useMemo(() => query ? lines.flatMap((line, index) => line.toLowerCase().includes(query.toLowerCase()) ? [index + 1] : []) : [], [lines, query]);
  const activeIndex = matches.length ? matchIndex % matches.length : 0;
  const scrollToLine = useCallback((line: number) => {
    const container = scrollRef.current, row = document.getElementById(`L${line}`);
    if (!container || !row) return;
    container.scrollTop += row.getBoundingClientRect().top - container.getBoundingClientRect().top - (container.clientHeight - row.getBoundingClientRect().height) / 2;
  }, []);

  useEffect(() => {
    let disposed = false; setTokens(null);
    if (!preview || simple || editing || showDocument || showBlame || text.length > 100_000 || !grammar) return;
    void highlightCode(text, grammar, theme).then(result => { if (!disposed) setTokens(result); }).catch(() => {});
    return () => { disposed = true; };
  }, [grammar, preview, simple, editing, showDocument, showBlame, text, theme]);
  useEffect(() => {
    const element = scrollRef.current; if (!element) return;
    try { element.scrollTop = Number(sessionStorage.getItem(storageKey) || 0); } catch {}
    const save = () => { try { sessionStorage.setItem(storageKey, String(element.scrollTop)); } catch {} };
    element.addEventListener('scroll', save); return () => element.removeEventListener('scroll', save);
  }, [storageKey, showDocument, showBlame]);
  useEffect(() => {
    if (!/^#L\d+$/.test(location.hash)) return;
    const timer = setTimeout(() => scrollToLine(Number(location.hash.slice(2))), 50);
    return () => clearTimeout(timer);
  }, [location.hash, scrollToLine, showDocument, showBlame]);
  useEffect(() => {
    if (matches.length) scrollToLine(matches[activeIndex]);
  }, [matches, activeIndex, scrollToLine]);
  const goToLine = (line: number) => {
    navigate({ pathname: location.pathname, search: location.search, hash: `#L${line}` });
    scrollToLine(line);
  };
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); setCopyFailed(false); setCopied(true); setTimeout(() => setCopied(false), 1800); }
    catch { setCopyFailed(true); }
  };
  const pdfPreview = simple ? documentPdfPreview(id, file) : undefined;
  const officeKind = /\.docx$/i.test(file.name) ? 'word' : /\.pptx$/i.test(file.name) ? 'slides' : undefined;
  if (simple) return <section className="light-file-reading">
    <header className="file-toolbar">
      <div><FileCode2 size={16} aria-hidden="true" /><strong title={file.path}>{file.name}</strong><span>{sizeLabel(file.size)}</span></div>
      <div>{compareUrl && <Link className="button secondary" to={compareUrl}>与当前版对比</Link>}
        {pdfPreview && <a className="button secondary" href={pdfPreview} target="_blank" rel="noopener noreferrer">预览此版本 PDF</a>}
        <a className="button secondary" href={file.downloadUrl} download><ArrowDownToLine size={16} aria-hidden="true" />下载文件</a>
      </div>
    </header>
    {documentTools}
    <div className="document-reading-content">
      {pdfPreview ? <p className="light-files-notice">在新标签页阅读此版本，也可下载原件。</p>
        : officeReader && officeKind && file.size > 0 && file.size <= MAX_OFFICE_EDIT_BYTES && /^[a-f0-9]{40}$/i.test(file.commitSha)
          ? <Suspense fallback={<p className="light-files-notice" role="status">正在打开文档…</p>}>
            <OfficeReading repoId={id} commit={file.commitSha} path={file.path} kind={officeKind} />
          </Suspense> : !preview ? <p className="light-files-notice">{file.binary || binaryDocument ? `请下载${documentKind(file.name) ? '这份' + documentKind(file.name) + '文件' : '原件'}后打开。` : '文件较大，请下载后查看。'}</p>
        : showDocument ? <div className="document-scroll"><article className="document-markdown" tabIndex={0} aria-label={`${file.name} 文件内容`}><DocumentMarkdown text={text} repoId={id} commit={file.commitSha} path={file.path} /></article></div>
        : <pre className="light-plain-text" tabIndex={0} aria-label={`${file.name} 文件内容`}>{text}</pre>}
    </div>
  </section>;
  if (editing && editable) return <section className="file-panel"><header className="file-toolbar"><div><Pencil size={16} /><strong>{file.name}</strong></div></header><OnlineFileEditor file={file} target={editTarget} onCancel={() => setEditing(false)} /></section>;
  return <section className="file-panel" onKeyDown={event => {
    if (!preview || showDocument || showBlame || !(event.ctrlKey || event.metaKey)) return;
    if (event.key.toLowerCase() === 'f') { event.preventDefault(); searchRef.current?.focus(); searchRef.current?.select(); }
    if (event.key.toLowerCase() === 'g') { event.preventDefault(); lineRef.current?.focus(); lineRef.current?.select(); }
  }}>
    <header className="file-toolbar"><div><FileCode2 size={16} /><strong title={file.name}>{file.name}</strong><span>{sizeLabel(file.size)}</span>{preview && <span>{lines.length} 行</span>}</div><div>{markdown && preview ? <div className="markdown-view-switch" role="group" aria-label="Markdown 显示方式"><button type="button" aria-pressed={showDocument && !showBlame} onClick={showPreview}>预览</button><button type="button" aria-pressed={!showDocument && !showBlame} onClick={() => { setBlame(false); setView("source"); }}>源码</button></div> : null}{canBlame && <button type="button" className="button small secondary" aria-pressed={showBlame} onClick={() => setBlame(!blame)}>逐行溯源</button>}{editable && <button type="button" className="button small secondary" onClick={() => setEditing(true)}><Pencil size={15} />在线编辑</button>}{preview && <button className="icon-button" onClick={copy} aria-label="复制文件内容" title={copied ? '已复制' : '复制文件内容'}>{copied ? <Check size={16} /> : <Clipboard size={16} />}</button>}<a className="icon-button" href={file.downloadUrl} download aria-label="下载文件" title="下载文件"><ArrowDownToLine size={17} /></a></div></header>
    {copied && <p className="reader-notice" role="status">文件内容已复制</p>}
    {copyFailed && <p className="inline-error" role="alert">浏览器不允许复制，请手动选择文本或下载文件。</p>}
    {preview && !showDocument && !showBlame && <div className="reader-tools">
      <form className="reader-search" role="search" aria-label="在当前文件中查找" onSubmit={event => { event.preventDefault(); if (matches.length) { const next = (activeIndex + 1) % matches.length; goToLine(matches[next]); setMatchIndex(next); } }}>
        <Search size={15} /><input ref={searchRef} type="search" aria-label="查找文件内容" placeholder="查找当前文件…" value={query} onChange={event => { setQuery(event.target.value); setMatchIndex(0); }} onKeyDown={event => { if (event.key === 'Escape') { setQuery(''); scrollRef.current?.focus(); } }} />
        <span className="reader-match-count" role="status">{query ? matches.length ? `匹配行 ${activeIndex + 1}/${matches.length}` : '没有匹配内容' : 'Ctrl+F'}</span>
        <button className="icon-button" type="button" aria-label="上一个匹配行" disabled={!matches.length} onClick={() => setMatchIndex((activeIndex - 1 + matches.length) % matches.length)}><ChevronUp size={15} /></button>
        <button className="icon-button" type="button" aria-label="下一个匹配行" disabled={!matches.length} onClick={() => setMatchIndex(activeIndex + 1)}><ChevronDown size={15} /></button>
        {query && <button className="icon-button" type="button" aria-label="清空文件查找" onClick={() => { setQuery(''); searchRef.current?.focus(); }}><X size={14} /></button>}
      </form>
      <div className="reader-line-tools"><form className="reader-goto" onSubmit={event => { event.preventDefault(); const line = Number(lineInput); if (!/^\d+$/.test(lineInput) || !Number.isSafeInteger(line) || line < 1 || line > lines.length) { setLineError(`请输入 1 到 ${lines.length} 之间的行号。`); return; } setLineError(''); goToLine(line); }}><input ref={lineRef} aria-label="跳转行号" inputMode="numeric" placeholder="行号" value={lineInput} onChange={event => { setLineInput(event.target.value); setLineError(''); }} /><button type="submit" className="reader-goto-button">跳转</button></form><button className="reader-wrap" aria-pressed={wrap} onClick={() => setWrap(!wrap)}><WrapText size={15} />自动换行</button></div>
    </div>}
    {lineError && !showBlame && <p className="inline-error" role="alert">{lineError}</p>}
    {!preview ? <div className="state-card"><FileCode2 size={30} /><h3>{file.binary ? '这个文件适合下载查看' : '文件较大，已暂停预览'}</h3><p>{file.binary ? '非文本文件不会在代码阅读区直接打开。' : '为保持阅读流畅，请下载后在本地打开。'}</p><a className="button secondary" href={file.downloadUrl} download><ArrowDownToLine size={16} />下载文件</a></div> : showBlame && blameAccount ? <FileBlamePanel file={file} repoId={id} account={blameAccount} /> : showDocument ? <div className="document-scroll"><article className="document-markdown" tabIndex={0} aria-label={`${file.name} 文件内容`}><DocumentMarkdown text={text} repoId={id} commit={file.commitSha} path={file.path} /></article></div> : <div ref={scrollRef} className={`code-scroll ${wrap ? 'code-wrap' : ''}`} tabIndex={0} aria-label={`${file.name} 文件内容`}><pre className="code-content"><code>{lines.map((line, index) => <span className={`code-line ${query && matches[activeIndex] === index + 1 ? 'search-current-line' : ''}`} id={`L${index + 1}`} key={index}><a className="line-number" href={`#L${index + 1}`} aria-label={`第 ${index + 1} 行永久链接`}>{index + 1}</a><span className="line-content">{query ? <Highlight text={line} query={query} /> : tokens?.[index] ? tokens[index].map((token, n) => <span key={n} style={{ color: token.color }}>{token.content || ' '}</span>) : line || ' '}</span></span>)}</code></pre></div>}
    <footer className="file-footer"><span>{showBlame ? "逐行溯源" : showDocument ? "Markdown 预览" : grammar || file.language || "纯文本"}</span><span>UTF-8 <i>·</i> {editable ? `分支 ${editTarget.branch}` : '只读浏览'}</span></footer>
  </section>;
}
