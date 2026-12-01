import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Check, ChevronLeft, ChevronRight, ClipboardCheck, Download, ExternalLink, FileText, Files, History, Pencil, Presentation, Send, Upload, X } from 'lucide-react';
import type { MeResponse } from '../shared/contracts';
import { DOCUMENT_DEMO_TITLE } from './document-demo-project';
import sampleData from './document-demo-samples.json';
import { accessDocumentDemo, checkDocumentDemoFile, type DocumentDemoState, type DocumentRevision, type OfficeKind } from './document-demo-store';
import type { OfficeEditResult } from './office-document';
import './document-demo.css';

type Section = { title: string; lines: string[] };
type SampleVersion = { id: string; asset: string; author: string; date: string; note: string; sections: Section[] };
type SampleDocument = {
  id: string; kind: 'word' | 'pdf' | 'slides'; title: string; extension: string; description: string;
  versions: SampleVersion[];
  practice?: { asset: string; note: string; sections: Section[] };
};
type Version = {
  id: string; number: number; date: string; note: string; author: string;
  asset?: string; sections?: Section[]; original?: Blob; revision?: DocumentRevision;
};
type Draft = { document: SampleDocument; base: string; file: File | null; note: string; practice: boolean; revisionId?: string; updatedAt?: string };
type Editing = { document: SampleDocument; base: string; version: Version; source: string | Blob; kind: OfficeKind };

const OfficeDemoEditor = lazy(() => import('./OfficeDemoEditor'));
const documents: SampleDocument[] = sampleData as SampleDocument[];
const types = { word: 'Word', pdf: 'PDF', slides: 'PPT' } as const;
const mime = { word: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pdf: 'application/pdf', slides: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' } as const;
const assetUrl = (name: string) => '/samples/documents/' + name;
const day = (value: string) => new Date(value).toLocaleDateString('zh-CN', { month: 'long', day: 'numeric', timeZone: 'Asia/Shanghai' });
const stamp = (value: string) => new Date(value).toLocaleString('zh-CN', { month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Shanghai' });
const message = (error: unknown) => error instanceof Error ? error.message : '暂时无法完成操作，请重试。';

function currentVersion(document: SampleDocument, state: DocumentDemoState) {
  return state[document.id]?.current ?? document.versions[document.versions.length - 1].id;
}
function allVersions(document: SampleDocument, state: DocumentDemoState): Version[] {
  const seed = document.versions.map((item, index) => ({ ...item, number: index + 1 }));
  const revisions = (state[document.id]?.revisions ?? []).map(item => ({
    ...item, author: '刘同学', revision: item,
    ...(item.practice ? { asset: document.practice?.asset, sections: document.practice?.sections } : {}),
  }));
  return [...seed, ...revisions].reverse();
}
function statusOf(version: Version, current: string) {
  const status = version.revision?.status;
  return version.id === current ? '当前版本' : status === 'draft' ? '新版草稿' : status === 'pending' ? '待审核' : status === 'returned' ? '已退回' : '历史版本';
}
function FileIcon({ document, small = false }: { document: SampleDocument; small?: boolean }) {
  const Icon = document.kind === 'slides' ? Presentation : FileText;
  return <span className="document-demo-file-icon" data-kind={document.kind} data-small={small || undefined}>
    <Icon size={small ? 17 : 20} aria-hidden="true" />
    {!small && <small>{types[document.kind]}</small>}
  </span>;
}

function Reader({ document, version }: { document: SampleDocument; version: Version }) {
  const [slide, setSlide] = useState(0);
  const [objectUrl, setObjectUrl] = useState('');
  useEffect(() => {
    if (!version.original) return;
    const url = URL.createObjectURL(version.original);
    setObjectUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [version.original]);
  const url = version.asset ? assetUrl(version.asset) : objectUrl;
  const sections = version.sections ?? [];
  const office = version.revision?.officePreview;
  const slides = office?.kind === 'slides' ? office.pages.map(page => ({
    title: page.blocks.find(block => block.role === 'title')?.text || page.label,
    lines: page.blocks.filter(block => block.role === 'body' || block.role === 'heading').map(block => block.text),
  })) : sections;
  const wordBlocks = office?.kind === 'word' ? office.pages[0]?.blocks : undefined;
  const filename = `${document.title} 第 ${version.number} 版.${document.extension}`;
  return <>
    <div className="document-demo-reader-tools">
      <span>{office || sections.length ? '内容预览' : '原件'}</span>
      {url && <div>
        {document.kind === 'pdf' && <a className="text-link" href={url} target="_blank" rel="noopener noreferrer"><ExternalLink size={15} />打开 PDF 原件</a>}
        <a className="text-link" href={url} download={filename}><Download size={15} />下载原件</a>
      </div>}
    </div>
    {document.kind === 'slides' && slides.length ? <div className="document-demo-slides">
      <section className="document-demo-slide" aria-live="polite">
        <small>课堂汇报</small><h3>{slides[slide].title}</h3>
        <ul>{slides[slide].lines.map((line, index) => <li key={index}>{line}</li>)}</ul>
      </section>
      <nav className="document-demo-slide-controls" aria-label="演示文稿翻页">
        <button type="button" className="icon-button" aria-label="上一张" disabled={slide === 0} onClick={() => setSlide(slide - 1)}><ChevronLeft size={19} /></button>
        <span>{slide + 1} / {slides.length}</span>
        <button type="button" className="icon-button" aria-label="下一张" disabled={slide + 1 === slides.length} onClick={() => setSlide(slide + 1)}><ChevronRight size={19} /></button>
      </nav>
    </div> : wordBlocks ? <div className="document-demo-paper-tray">
      <article className="document-demo-paper document-demo-edited-paper" aria-label={document.title + '内容预览'}>
        {wordBlocks.map(({ role, text }, index) => role === 'title' ? <h3 key={index}>{text}</h3> :
          role === 'heading' ? <h4 key={index}>{text}</h4> : <p key={index}>{text}</p>)}
      </article>
    </div> : sections.length ? <div className="document-demo-paper-tray">
      <article className="document-demo-paper" aria-label={document.title + '内容预览'}>
        <h3>{document.title}</h3><p className="document-demo-paper-meta">社区阅读空间调研 · 第 {version.number} 版</p>
        {sections.map(section => <section key={section.title}><h4>{section.title}</h4>{section.lines.map(line => <p key={line}>{line}</p>)}</section>)}
      </article>
    </div> : <div className="document-demo-uploaded">
      <FileIcon document={document} /><h3>{document.title}</h3>
      <p>{document.kind === 'pdf' ? '在新标签页打开 PDF 阅读。' : '可用网页编辑查看此文件的可编辑文字，或下载原件查看完整排版。'}</p>
    </div>}
  </>;
}

export default function DocumentDemoWorkspace({ me }: { me: MeResponse }) {
  const user = me.user!;
  const [params, setParams] = useSearchParams();
  const view = params.get('tab') === 'reviews' ? 'reviews' : 'files';
  const setView = (next: 'files' | 'reviews') => {
    if (next === view) return;
    setParams(current => {
      const updated = new URLSearchParams(current);
      if (next === 'reviews') updated.set('tab', next); else updated.delete('tab');
      return updated;
    });
  };
  const [data, setData] = useState<DocumentDemoState>({});
  const [ready, setReady] = useState(false), [storageError, setStorageError] = useState('');
  const [fileId, setFileId] = useState(documents[0].id), [pickedVersion, setPickedVersion] = useState('');
  const [panel, setPanel] = useState<'read' | 'versions'>('read');
  const [draft, setDraft] = useState<Draft | null>(null), [draftError, setDraftError] = useState('');
  const [busy, setBusy] = useState(false), [notice, setNotice] = useState(''), [error, setError] = useState('');
  const [feedback, setFeedback] = useState<Record<string, string>>({});
  const [editing, setEditing] = useState<Editing | null>(null), [editorDirty, setEditorDirty] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null), lock = useRef(false);
  const document = documents.find(item => item.id === fileId)!;
  const current = currentVersion(document, data);
  const versions = allVersions(document, data);
  const selected = versions.find(item => item.id === (pickedVersion || current)) ?? versions[0];
  const pending = documents.flatMap(file => (data[file.id]?.revisions ?? [])
    .filter(item => item.status === 'pending').map(revision => ({ file, revision })));
  const pendingFile = pending.find(item => item.file.id === fileId);
  const savedDraft = versions.find(item => item.revision?.status === 'draft');
  const disabled = !ready || !!storageError || busy;
  useEffect(() => {
    let active = true;
    accessDocumentDemo(user.id).then(value => { if (active) setData(value); })
      .catch(() => { if (active) setStorageError('浏览器存储不可用，仍可预览和下载样例。'); })
      .finally(() => { if (active) setReady(true); });
    return () => { active = false; };
  }, [user.id]);
  useEffect(() => {
    if (draft && !dialog.current?.open) dialog.current?.showModal();
  }, [draft]);
  useEffect(() => {
    if (!editorDirty) return;
    const beforeUnload = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    const stopNavigation = (event: MouseEvent) => {
      const target = event.target instanceof Element && event.target.closest('a[href], [role="radio"]');
      if (!target || target.getAttribute('target') === '_blank' || !target.closest('.app-layout')) return;
      if (!window.confirm('当前编辑尚未保存，确定离开？')) {
        event.preventDefault();
        event.stopPropagation();
      } else setEditorDirty(false);
    };
    window.addEventListener('beforeunload', beforeUnload);
    window.document.addEventListener('click', stopNavigation, true);
    return () => {
      window.removeEventListener('beforeunload', beforeUnload);
      window.document.removeEventListener('click', stopNavigation, true);
    };
  }, [editorDirty]);

  function closeEditor() {
    if (busy || editorDirty && !window.confirm('放弃尚未保存的修改？')) return false;
    setEditing(null); setEditorDirty(false);
    return true;
  }
  function select(file: SampleDocument, versionId = '') {
    if (editing && !closeEditor()) return;
    setFileId(file.id); setPickedVersion(versionId); setView('files'); setPanel('read');
  }
  function startUpdate() {
    setNotice(''); setError(''); setDraftError('');
    setDraft({ document, base: current, file: null, note: '', practice: false });
  }
  function startEditing(version = selected) {
    if (disabled || document.kind === 'pdf' || pendingFile) return;
    const source = version.original ?? (version.asset ? assetUrl(version.asset) : undefined);
    if (!source) return;
    setNotice(''); setError(''); setPanel('read');
    setEditing({ document, base: current, version, source, kind: document.kind });
  }
  async function saveEdited(result: OfficeEditResult) {
    if (!editing || lock.current) throw Error('编辑状态已变化，请重新打开文档。');
    const { document: target, base, version } = editing;
    const previousDraft = version.revision?.status === 'draft' ? version.revision : undefined;
    const id = previousDraft?.id ?? crypto.randomUUID();
    lock.current = true; setBusy(true);
    try {
      const state = await accessDocumentDemo(user.id, state => {
        const history = state[target.id] ?? { current: currentVersion(target, state), revisions: [] };
        if (history.current !== base || history.revisions.some(item => item.status === 'pending')) throw Error('当前版本或审核状态已变化，请重新打开文档。');
        const activeDraft = history.revisions.find(item => item.status === 'draft');
        const date = new Date().toISOString();
        if (previousDraft) {
          if (activeDraft?.id !== id || activeDraft.practice || activeDraft.updatedAt !== previousDraft.updatedAt) throw Error('这份草稿已被修改，请重新打开最新版。');
          const revision = { ...activeDraft, ...result, updatedAt: date };
          return { ...state, [target.id]: { ...history, revisions: history.revisions.map(item => item.id === id ? revision : item) } };
        }
        if (activeDraft) throw Error('这份文件已有草稿，请先打开现有草稿。');
        if (history.revisions.length >= 10) throw Error('该文件已达到本地示例的 10 条修订上限。');
        const revision: DocumentRevision = { ...result, id, basedOn: base, number: target.versions.length + history.revisions.length + 1,
          date, updatedAt: date, note: '网页编辑', status: 'draft' };
        return { ...state, [target.id]: { ...history, revisions: [...history.revisions, revision] } };
      });
      setData(state); setPickedVersion(id); setEditing(null); setEditorDirty(false);
      setNotice('已保存新版草稿。核对内容后，可提交审核。');
    } finally { lock.current = false; setBusy(false); }
  }
  function prepareReview(revision: DocumentRevision) {
    if (disabled || revision.status !== 'draft') return;
    setDraftError('');
    setDraft({ document, base: revision.basedOn, file: null, note: '', practice: false, revisionId: revision.id, updatedAt: revision.updatedAt });
  }
  async function submitDraft() {
    if (!draft || lock.current || (!draft.revisionId && !draft.practice && !draft.file) || !draft.note.trim()) return;
    lock.current = true; setBusy(true); setDraftError('');
    try {
      if (draft.file) await checkDocumentDemoFile(draft.file, draft.document.extension);
      const state = await accessDocumentDemo(user.id, state => {
        const { document: target } = draft;
        const history = state[target.id] ?? { current: currentVersion(target, state), revisions: [] };
        if (history.current !== draft.base) throw Error('当前版本已有变化，请重新打开更新窗口。');
        if (history.revisions.some(item => item.status === 'pending')) throw Error('这份文件还有一版待审核，请先处理。');
        const activeDraft = history.revisions.find(item => item.status === 'draft');
        if (draft.revisionId) {
          if (activeDraft?.id !== draft.revisionId || activeDraft.updatedAt !== draft.updatedAt) throw Error('草稿已变化，请刷新后查看最新版。');
          const revision = { ...activeDraft, note: draft.note.trim(), status: 'pending' as const, updatedAt: new Date().toISOString() };
          return { ...state, [target.id]: { ...history, revisions: history.revisions.map(item => item.id === revision.id ? revision : item) } };
        }
        if (activeDraft) throw Error('这份文件已有网页编辑草稿，请先处理草稿。');
        if (history.revisions.length >= 10) throw Error('该文件已达到本地示例的 10 条修订上限。');
        const revision: DocumentRevision = {
          id: crypto.randomUUID(), basedOn: history.current, number: target.versions.length + history.revisions.length + 1,
          date: new Date().toISOString(), note: draft.note.trim(), status: 'pending',
          ...(draft.practice ? { practice: true as const } : { original: draft.file!.slice(0, draft.file!.size, mime[target.kind]) }),
        };
        return { ...state, [target.id]: { ...history, revisions: [...history.revisions, revision] } };
      });
      setData(state); dialog.current?.close(); setView('reviews'); setNotice('新版已送入本地审核队列，当前版本仍可使用。');
    } catch (failure) { setDraftError(message(failure)); }
    finally { lock.current = false; setBusy(false); }
  }
  async function decide(file: SampleDocument, revision: DocumentRevision, adopted: boolean) {
    if (lock.current || (!adopted && !feedback[revision.id]?.trim())) return;
    lock.current = true; setBusy(true); setError(''); setNotice('');
    try {
      const state = await accessDocumentDemo(user.id, state => {
        const history = state[file.id];
        const live = history?.revisions.find(item => item.id === revision.id);
        if (!history || !live || live.status !== 'pending') throw Error('这条审核已处理，请刷新查看。');
        if (adopted && live.basedOn !== history.current) throw Error('当前版本已有变化，请先核对新版。');
        return { ...state, [file.id]: { current: adopted ? live.id : history.current,
          revisions: history.revisions.map(item => item.id === live.id ? { ...item, status: adopted ? 'adopted' : 'returned', decidedAt: new Date().toISOString(), feedback: feedback[revision.id]?.trim() || undefined } : item) } };
      });
      setData(state); select(file); setNotice(adopted ? '新版已采用，旧版仍可在版本历史打开。' : '已退回修改，可在版本历史查看意见。');
    } catch (failure) { setError(message(failure)); }
    finally { lock.current = false; setBusy(false); }
  }
  return <section className="document-demo" aria-labelledby="document-demo-project-title">
      <header className="document-demo-heading"><div><Link className="back-link" to="/projects"><ArrowLeft size={14} aria-hidden="true" />我的项目</Link><h1 id="document-demo-project-title">{DOCUMENT_DEMO_TITLE}</h1></div>
        <nav aria-label="文档项目导航"><button className="button secondary" type="button" aria-current={view === 'files' ? 'page' : undefined} onClick={() => setView('files')}><Files size={16} />项目文件</button>
          <button className="button secondary" type="button" aria-current={view === 'reviews' ? 'page' : undefined} onClick={() => { if (!editing || closeEditor()) setView('reviews'); }}><ClipboardCheck size={16} />小组审核{pending.length > 0 && <span className="document-demo-count">{pending.length}</span>}</button></nav>
      </header>
      {storageError && <p role="alert" className="document-demo-message">{storageError}</p>}
      {error && <p role="alert" className="document-demo-message">{error}</p>}
      {notice && <p role="status" className="document-demo-message"><Check size={16} />{notice}</p>}
      {view === 'files' ? <div className="document-demo-grid">
        <aside className="document-demo-library" aria-labelledby="document-demo-library-title"><h2 id="document-demo-library-title">小组文件 <span>{documents.length}</span></h2>
          <ul>{documents.map(file => <li key={file.id}><button type="button" aria-current={fileId === file.id ? 'true' : undefined} onClick={() => select(file)}>
            <FileIcon small document={file} /><span><strong>{file.title}</strong><small>{file.description}</small></span><ChevronRight size={14} aria-hidden="true" />
          </button></li>)}</ul>
        </aside>
        <section className="document-demo-document" aria-label="当前文件" data-editing={!!editing || undefined}>
          <header className="document-demo-document-head"><div><h2>{document.title}.{document.extension}</h2><small><span className="document-demo-version-status" data-status={selected.revision?.status}>{statusOf(selected, current)}</span>第 {selected.number} 版 · {selected.author} · {day(selected.date)}</small></div>
            <div>{!editing && selected.id !== current && <button type="button" className="button secondary" onClick={() => select(document)}><ArrowLeft size={16} />返回当前版</button>}
              {!editing && (pendingFile ? <button type="button" className="button secondary" onClick={() => setView('reviews')}>查看审核进度 <ArrowRight size={16} /></button>
                : savedDraft && savedDraft.id !== selected.id ? <button type="button" className="button primary" onClick={() => select(document, savedDraft.id)}>打开新版草稿</button>
                : selected.revision?.status === 'draft' ? <>
                    <button type="button" className="button secondary" disabled={disabled} onClick={() => startEditing()}><Pencil size={16} />继续编辑</button>
                    <button type="button" className="button primary" disabled={disabled} onClick={() => prepareReview(selected.revision!)}><Send size={16} />提交审核</button>
                  </> : <>
                    {document.kind !== 'pdf' && <button type="button" className="button primary" disabled={disabled} onClick={() => startEditing()}><Pencil size={16} />网页编辑</button>}
                    <button type="button" className={`button ${document.kind === 'pdf' ? 'primary' : 'secondary'}`} disabled={disabled} onClick={startUpdate}><Upload size={16} />上传新版</button>
                  </>)}
            </div>
          </header>
          {editing ? <Suspense fallback={<p role="status" className="office-demo-loading">正在加载编辑器…</p>}>
            <OfficeDemoEditor key={editing.version.id} title={editing.document.title} source={editing.source} kind={editing.kind} onSave={saveEdited} onClose={closeEditor} setDirty={setEditorDirty} />
          </Suspense> : <>
          <div className="document-demo-tabs" aria-label="文件视图"><button type="button" aria-pressed={panel === 'read'} onClick={() => setPanel('read')}><FileText size={16} />阅读</button>
            <button type="button" aria-pressed={panel === 'versions'} onClick={() => setPanel('versions')}><History size={16} />版本历史</button></div>
          {panel === 'read' ? <Reader key={selected.id} document={document} version={selected} />
            : <ol className="document-demo-versions">{versions.map(item => <li key={item.id}><div><strong>第 {item.number} 版</strong><span>{statusOf(item, current)}</span>
              <small>{item.author} · {stamp(item.date)}</small><p>{item.note}</p>{item.revision?.feedback && <p className="document-demo-feedback">审核意见 · {item.revision.feedback}</p>}
              {item.revision?.decidedAt && <small>模拟审核 · {stamp(item.revision.decidedAt)}</small>}</div>
              <button type="button" className="button secondary" aria-label={'打开第 ' + item.number + ' 版'} onClick={() => select(document, item.id)}>打开此版</button></li>)}</ol>}
          </>}
        </section>
      </div> : <section className="document-demo-review-list" aria-labelledby="document-demo-review-title">
        <header><h2 id="document-demo-review-title">小组审核</h2><p>使用模拟审核练习退回和采用。采用前，小组继续使用当前版本。</p></header>
        {!pending.length && <p className="document-demo-empty">暂无待审核文件。</p>}
        {pending.map(({ file, revision }) => <article key={revision.id} className="document-demo-review">
          <div className="document-demo-review-title"><FileIcon small document={file} /><div><h3>{file.title}</h3><p>第 {revision.number} 版 · 刘同学 · {stamp(revision.date)}</p></div></div>
          <p>{revision.note}</p>
          <button type="button" className="text-link" onClick={() => select(file, revision.id)}>查看待审版 <ArrowRight size={16} /></button>
          <label>模拟审核意见<textarea value={feedback[revision.id] || ''} maxLength={500} rows={2} onChange={event => setFeedback({ ...feedback, [revision.id]: event.target.value })} placeholder="退回时请填写修改意见" /></label>
          <div className="document-demo-review-actions"><button type="button" className="button secondary" disabled={busy || !feedback[revision.id]?.trim()} onClick={() => void decide(file, revision, false)}>模拟退回修改</button>
            <button type="button" className="button primary" disabled={busy} onClick={() => void decide(file, revision, true)}>模拟采用新版</button></div>
        </article>)}
      </section>}
      <footer className="document-demo-footer">新版草稿和模拟审核记录保存在当前浏览器。</footer>
    <dialog className="document-demo-dialog" ref={dialog} aria-labelledby="document-demo-send-title" onClose={() => { setDraft(null); setDraftError(''); }}
      onCancel={event => { if (busy) event.preventDefault(); }}
      onClick={event => { if (event.target === event.currentTarget && !busy) dialog.current?.close(); }}>
      {draft && <form onSubmit={event => { event.preventDefault(); void submitDraft(); }}>
        <header><h2 id="document-demo-send-title">{draft.revisionId ? '提交审核' : '上传新版'}</h2><button type="button" className="icon-button" aria-label="关闭窗口" disabled={busy} onClick={() => dialog.current?.close()}><X size={20} /></button></header>
        <p className="document-demo-draft-target">{draft.document.title}.{draft.document.extension}</p>
        {!draft.revisionId && <><p>可将用其他软件修改的文件上传送审。</p>
        <label>选择修改后的文件<input type="file" accept={'.' + draft.document.extension} disabled={busy} onChange={event => { setDraft({ ...draft, file: event.target.files?.[0] || null, practice: false }); setDraftError(''); }} /></label>
        {draft.document.practice && <button type="button" className="text-link" disabled={busy} onClick={() => { setDraft({ ...draft, file: null, practice: true, note: draft.document.practice!.note }); setDraftError(''); }}>使用报告修订稿示例</button>}
        {draft.practice && <p role="status">已选中报告修订稿示例。</p>}</>}
        <label>修改说明<textarea value={draft.note} maxLength={500} rows={3} disabled={busy} required onChange={event => setDraft({ ...draft, note: event.target.value })} placeholder="简要说明改了什么" /></label>
        {draftError && <p className="inline-error" role="alert">{draftError}</p>}
        <div className="document-demo-review-actions"><button type="button" className="button secondary" disabled={busy} onClick={() => dialog.current?.close()}>取消</button>
          <button type="submit" className="button primary" disabled={busy || (!draft.revisionId && !draft.file && !draft.practice) || !draft.note.trim()}>{busy ? '正在保存…' : draft.revisionId ? '确认送审' : '保存并送审'}</button></div>
      </form>}
    </dialog>
  </section>;
}
