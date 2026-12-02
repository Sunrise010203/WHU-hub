import './document-demo.css';
import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Save } from 'lucide-react';
import type { OfficeKind } from './document-demo-store';
import type { OfficeEditResult, OfficeEditSession } from './office-document';

const labels = { title: '标题', heading: '小节标题', body: '正文', caption: '页眉或页码' };

export default function OfficeDemoEditor({ title, source, kind, onSave, onClose, setDirty, actionLabel = '保存新版' }: {
  title: string;
  source: Blob | string;
  kind: OfficeKind;
  onSave: (result: OfficeEditResult) => Promise<void>;
  onClose: () => void;
  setDirty: (dirty: boolean) => void;
  actionLabel?: string;
}) {
  const [session, setSession] = useState<OfficeEditSession>();
  const [values, setValues] = useState<Record<string, string>>({});
  const [page, setPage] = useState(0);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const fields = session?.pages[page]?.fields ?? [];
  const dirty = !!Object.keys(values).length;

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const { openOfficeDocument } = await import('./office-document');
        const blob = typeof source === 'string' ? await fetch(source, { signal: controller.signal }).then(response => {
          if (!response.ok) throw Error('暂时无法读取原件，请稍后重试。');
          return response.blob();
        }) : source;
        const office = await openOfficeDocument(blob, kind);
        if (!controller.signal.aborted) setSession(office);
      } catch (failure) {
        if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : '无法打开这份文档。');
      }
    }
    void load();
    return () => controller.abort();
  }, [source, kind]);

  function edit(id: string, original: string, value: string) {
    const normalized = value.replace(/[\r\n\t]+/g, ' ');
    const next = { ...values };
    if (normalized === original) delete next[id]; else next[id] = normalized;
    setValues(next);
    setDirty(Object.keys(next).length > 0);
    setError('');
  }

  async function save() {
    if (!session || !dirty || lock.current) return;
    lock.current = true; setBusy(true); setError('');
    try {
      // Let the saving state paint before serializing the archive.
      await new Promise<void>(resolve => setTimeout(resolve, 0));
      await onSave(session.save(values));
    } catch (failure) { setError(failure instanceof Error ? failure.message : '无法保存这份文档。'); }
    finally { lock.current = false; setBusy(false); }
  }

  return <form className="office-demo-editor" onSubmit={event => { event.preventDefault(); void save(); }} aria-label="网页编辑器">
    <header className="office-demo-toolbar">
      <div><strong>网页编辑</strong><span>{kind === 'slides' ? '保留幻灯片原有排版' : '保留原有段落结构'}</span></div>
      <div><button type="button" className="button secondary" disabled={busy} onClick={onClose}>取消编辑</button>
        <button type="submit" className="button primary" disabled={!dirty || busy}><Save size={16} aria-hidden="true" />{busy ? '正在保存…' : actionLabel}</button></div>
    </header>
    {error && <p role="alert" className="inline-error">{error}</p>}
    {!session && !error && <p role="status" className="office-demo-loading">正在打开{title}…</p>}
    {session && <div className="office-demo-editor-tray">
      {kind === 'slides' && <nav className="document-demo-slide-controls" aria-label="编辑幻灯片翻页">
        <button type="button" className="icon-button" aria-label="编辑上一页" disabled={page === 0 || busy} onClick={() => setPage(page - 1)}><ChevronLeft size={18} /></button>
        <span>第 {page + 1} / {session.pages.length} 页</span>
        <button type="button" className="icon-button" aria-label="编辑下一页" disabled={page + 1 === session.pages.length || busy} onClick={() => setPage(page + 1)}><ChevronRight size={18} /></button>
      </nav>}
      <div className="office-demo-fields" data-kind={kind}>
        {fields.map((field, index) => field.role === 'caption' ? null : <label key={field.id} data-role={field.role}>
          <span>{labels[field.role]}{!field.editable ? ' · 只读' : ''}</span>
          <textarea aria-label={labels[field.role] + ' ' + (index + 1)} value={values[field.id] ?? field.text}
            maxLength={4000} rows={field.role === 'body' ? Math.max(2, Math.ceil(field.text.length / 45)) : 1}
            readOnly={!field.editable} disabled={busy} onChange={event => edit(field.id, field.text, event.target.value)} />
        </label>)}
      </div>
    </div>}
  </form>;
}
