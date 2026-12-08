import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Pencil, Upload, UserCheck } from 'lucide-react';
import type { MeResponse, PullRequest, Repository, ReviewerCandidates, ReviewerRequests, User, WebChangeResult } from '../shared/contracts';
import { BINARY_CHANGE_MAX_BYTES, MAX_OFFICE_EDIT_BYTES, type WebChangeReconcileResult } from '../shared/version-lifecycle';
import { API, ApiFailure, post, request } from './api';
import { useWorkflowLeaveGuard } from './workflow-write';
import { currentDocument, encodeDocument, findDocumentPull, matchesDocumentPull, readDocumentOperation, shaPattern, type SavedDocumentOperation } from './document-version-operation';
import { validatePath } from './web-upload-data';

const OfficeEditor = lazy(() => import('./OfficeDemoEditor'));

const message = (error: unknown) => error instanceof TypeError ? '连接中断。请先核对操作结果。' :
  error instanceof Error ? error.message : '操作暂未完成，请稍后重试。';
const rejected = (error: unknown) => error instanceof ApiFailure && (
  [400, 401, 403, 404, 413, 422].includes(error.status) ||
  ['WEB_WRITE_DISABLED', 'REVIEWER_REQUESTS_DISABLED', 'STALE_BASE', 'STALE_PULL', 'STALE_REVIEWER_REQUEST'].includes(error.code ?? '')
);

type UploadTarget =
  | { path: string; commit: string; size: number; incomingFile?: never; onIncomingFileChange?: never; onBusyChange?: never }
  | { path?: never; commit?: never; size?: never; incomingFile?: File; onIncomingFileChange: (file: File | undefined) => void; onBusyChange: (busy: boolean) => void };

export default function DocumentVersionUpload({ me, repo, path, commit, size, incomingFile, onIncomingFileChange, onBusyChange }: {
  me: MeResponse; repo: Repository;
} & UploadTarget) {
  const prefix = `${API}/repos/${repo.id}`;
  const create = path === undefined;
  const key = create ? `luojia:document-create-op:${me.user!.id}:${repo.id}` :
    `luojia:document-op:${me.user!.id}:${repo.id}:${path}`;
  const [op, setOperation] = useState(() => readDocumentOperation(key));
  const [open, setOpen] = useState(!!op);
  const [file, setFile] = useState<File | null>(null);
  const [editing, setEditing] = useState(false);
  const [editorDirty, setEditorDirty] = useState(false);
  const [officeDraft, setOfficeDraft] = useState(false);
  const officeKind = path && (/\.docx$/i.test(path) ? 'word' : /\.pptx$/i.test(path) ? 'slides' : undefined);
  const [confirmed, confirm] = useState(false);
  const [busy, setBusy] = useState(false);
  useWorkflowLeaveGuard(editorDirty || !!file, busy);
  const locked = useRef(false);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [base, setBase] = useState(commit ?? '');
  const [conflict, setConflict] = useState(false);
  const [existingPath, setExistingPath] = useState('');
  const targetPath = path ?? op?.fingerprint.files[0]?.path ?? file?.name ?? '';
  const editorSource = prefix + '/office-source?' + new URLSearchParams({ commit: base, path: targetPath });
  const handledFile = useRef<File | undefined>(undefined);
  const confirmationInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (handledFile.current === incomingFile) return;
    handledFile.current = incomingFile;
    if (!incomingFile) {
      setFile(null); confirm(false);
      return;
    }
    setOpen(true);
    if (locked.current || op) {
      setNote('请先核对这份 Word 的上传和审核状态。');
      return;
    }
    setError(''); setNote(''); setExistingPath(''); confirm(false);
    setFile(incomingFile);
  }, [incomingFile, op]);
  useEffect(() => {
    if (create && file && open) confirmationInput.current?.focus({ preventScroll: true });
  }, [create, file, open]);
  function closeEditor() {
    if (editorDirty && !window.confirm('放弃本次未保存的文字修改？')) return;
    setEditing(false); setEditorDirty(false);
  }
  const [pull, setPull] = useState<PullRequest>();
  const [people, setPeople] = useState<User[]>([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [selected, select] = useState('');
  const [sent, setSent] = useState(false);
  function save(value: SavedDocumentOperation | null) {
    if (value) sessionStorage.setItem(key, JSON.stringify(value));
    else sessionStorage.removeItem(key);
    setOperation(value);
  }
  async function run(action: () => Promise<void>) {
    if (locked.current) return;
    locked.current = true;
    setBusy(true); onBusyChange?.(true); setError(''); setNote('');
    try { await action(); } catch (failure) { setError(message(failure)); }
    finally { setBusy(false); onBusyChange?.(false); locked.current = false; }
  }
  function scope(p: PullRequest) {
    return { headRepoId: p.headRepoId, base: p.baseSha, head: p.headSha };
  }
  function reviewerEndpoint(p: PullRequest) {
    return `${prefix}/pulls/${p.number}/reviewer-requests`;
  }
  function checkReviewContext(p: PullRequest, data: ReviewerRequests | ReviewerCandidates) {
    const c = data.context;
    if (c.number !== p.number || c.baseRepoId !== repo.id || c.headRepoId !== repo.id ||
        c.baseSha !== p.baseSha || c.headSha !== p.headSha || c.baseBranch !== p.base || c.headBranch !== p.head) {
      throw Error('审核版本已变化，请重新核对。');
    }
  }
  async function reviewers(p: PullRequest) {
    const data = await request<ReviewerRequests>(`${reviewerEndpoint(p)}?${new URLSearchParams({ ...scope(p), headRepoId: String(p.headRepoId) })}`);
    checkReviewContext(p, data);
    return data;
  }
  async function candidates(p: PullRequest, nextPage: number) {
    const result = await request<ReviewerCandidates>(`${reviewerEndpoint(p)}/candidates?${new URLSearchParams({ ...scope(p), headRepoId: String(p.headRepoId), page: String(nextPage) })}`);
    checkReviewContext(p, result);
    setPeople(result.items); setPage(nextPage); setHasMore(result.hasMore && nextPage < 20); select('');
  }
  const checkPull = async (value: SavedDocumentOperation) => {
    setSent(false);
    setPull(undefined);
    const p = await findDocumentPull(prefix, repo.id, value);
    if (!p || !matchesDocumentPull(p, repo.id, value) && !(p.merged && p.number === value.pullNumber &&
      p.baseRepoId === repo.id && p.headRepoId === repo.id && p.base === value.baseBranch &&
      p.head === value.fingerprint.branch && p.headSha === value.commit)) {
      setPull(undefined);
      setPeople([]);
      setSent(false);
      setNote('暂未确认原审核。请保留这份记录，稍后再核对。');
      return;
    }
    if (p.number !== value.pullNumber) save({ ...value, pullNumber: p.number });
    setPull(p);
    if (p.merged || p.state === 'closed') return;
    if (value.reviewer) {
      const data = await reviewers(p);
      const found = data.items.some(person => person.id === value.reviewer?.id && person.login === value.reviewer.login);
      setSent(found);
      if (!found) {
        save({ ...value, pullNumber: p.number, reviewer: undefined });
        setNote('当前审核名单里没有这位队友。请重新选择并确认。');
      }
    }
  };
  const submit = () => run(async () => {
    if (!file || !confirmed || op || !me.collaborationFeatures?.documentUpload) return;
    if (file.size > BINARY_CHANGE_MAX_BYTES) throw Error('请选择不超过 100 MB 的文件。');
    if (create) {
      if (repo.empty || repo.pullsEnabled === false) throw Error('请先初始化项目并启用文件审核。');
      validatePath(targetPath);
      const { checkDocumentDemoFile } = await import('./document-demo-store');
      await checkDocumentDemoFile(file, 'docx');
    }
    const current = await currentDocument(prefix, repo.defaultBranch, targetPath);
    if (create && current.exists) {
      setExistingPath(targetPath); confirm(false);
      throw Error('项目已有同名文件。请打开原文件并使用「上传新版」，或选择另一个文件名。');
    }
    if (!create && (current.commit !== base || !current.exists)) {
      setConflict(true); confirm(false);
      return;
    }
    const baseSha = create ? current.commit : base;
    const operation = create ? 'create' : 'update';
    const { blobSha, contentBase64 } = await encodeDocument(file);
    const branch = 'document-' + crypto.randomUUID();
    const value: SavedDocumentOperation = {
      baseBranch: repo.defaultBranch,
      fingerprint: { branch, baseSha, files: [{ path: targetPath, operation, blobSha }] },
    };
    save(value);
    try {
      const result = await post<WebChangeResult>(`${prefix}/binary-changes`, me.csrfToken, {
        baseBranch: value.baseBranch, baseSha, newBranch: branch, message: create ? '上传 Word 文档' : '上传文件新版', confirm: true,
        files: [{ path: targetPath, operation, contentBase64 }],
      });
      if (result.branch !== branch || result.baseSha !== baseSha || !shaPattern.test(result.commitSha) ||
          result.files.length !== 1 || result.files[0].path !== targetPath || result.files[0].operation !== operation) {
        throw Error('上传回执与本次文件不一致，请核对原结果。');
      }
      save({ ...value, commit: result.commitSha }); setFile(null); onIncomingFileChange?.(undefined); confirm(false);
    } catch (failure) {
      if (rejected(failure)) {
        save(null);
        if (failure instanceof ApiFailure && failure.code === 'STALE_BASE') { setConflict(!create); confirm(false); }
      } else { setFile(null); onIncomingFileChange?.(undefined); }
      throw failure;
    }
  });
  const reconcile = () => run(async () => {
    if (!op) return;
    if (op.commit) return checkPull(op);
    const result = await post<WebChangeReconcileResult>(`${prefix}/changes/reconcile`, me.csrfToken, op.fingerprint);
    if (result.state === 'confirmed' && result.branch === op.fingerprint.branch && result.baseSha === op.fingerprint.baseSha && shaPattern.test(result.commitSha)) {
      save({ ...op, commit: result.commitSha });
    } else setNote('目前还无法确认上传结果，请稍后再核对。');
  });
  const createReview = () => run(async () => {
    if (!op?.commit || op.pullAttempted || op.pullNumber) return;
    const pending = { ...op, pullAttempted: true };
    save(pending);
    try {
      const result = await post<PullRequest>(`${prefix}/pulls`, me.csrfToken, {
        title: `${create ? '审核文档' : '审核新版'}：${Array.from(targetPath.split('/').at(-1) ?? '').slice(0, 45).join('')}`, body: '',
        base: op.baseBranch, head: op.fingerprint.branch, baseSha: op.fingerprint.baseSha, headSha: op.commit,
      });
      if (!matchesDocumentPull(result, repo.id, pending) || !Number.isSafeInteger(result.number) || result.number < 1) {
        throw Error('无法确认新建的审核记录，请核对原结果。');
      }
      const known = { ...pending, pullNumber: result.number };
      save(known);
      await checkPull(known);
    } catch (failure) {
      if (!readDocumentOperation(key)?.pullNumber && rejected(failure)) {
        save(op);
        if (failure instanceof ApiFailure && failure.code === 'STALE_PULL') setNote('项目当前版本已变化。请先核对已上传的版本，再从项目「更多」打开 Gitea 处理这次审核。');
      }
      throw failure;
    }
  });
  const askReviewer = () => run(async () => {
    const person = people.find(item => String(item.id) === selected);
    if (!op || !pull || !person || op.reviewer || pull.merged || pull.state !== 'open') return;
    const data = await reviewers(pull);
    const reviewer = { id: person.id, login: person.login };
    const present = (value: ReviewerRequests) => value.items.some(user => user.id === reviewer.id && user.login === reviewer.login);
    const pending = { ...op, reviewer };
    save(pending);
    if (present(data)) { setSent(true); return; }
    try {
      const result = await post<ReviewerRequests>(reviewerEndpoint(pull), me.csrfToken, {
        ...scope(pull), action: 'add', login: reviewer.login, reviewerId: reviewer.id,
        expectedRevision: data.revision, nonAtomic: true, confirm: true,
      });
      checkReviewContext(pull, result);
      if (!present(result)) throw Error('暂未确认这位队友的审核请求，请核对审核名单。');
      setSent(true);
    } catch (failure) {
      if (rejected(failure)) save(op);
      throw failure;
    }
  });
  const canRequest = me.collaborationFeatures?.documentReviewerRequest;
  const canEditOffice = !!officeKind && !!size && size <= MAX_OFFICE_EDIT_BYTES;
  const canStartOffice = canEditOffice && !op && !file && !editing && !busy && !conflict;
  const steps = [create ? '选择文件' : '选择或修订', '核对并保存', ...(repo.pullsEnabled === false ? [] : ['建立审核记录', ...(canRequest ? ['邀请队友'] : [])])];
  const stage = op?.pullNumber ? (canRequest && !sent ? 3 : steps.length) : op?.commit ? 2 : file || op ? 1 : 0;
  const editingBase = op?.fingerprint.baseSha || base;
  return <section className="ac-document-upload" data-document-create={create && open ? '' : undefined}>
    <div className="document-operation-actions">
      {canEditOffice && !op && <button type="button" className="button primary ac-primary" disabled={!canStartOffice}
        onClick={() => { setOpen(true); setEditing(true); }}><Pencil size={17} aria-hidden="true" />在线修订</button>}
      <button type="button" className={(create && open) || (canEditOffice && !op) ? 'button secondary' : 'button primary ac-primary'} aria-expanded={open}
        onClick={() => setOpen(!open)} disabled={editing || busy}>
        <Upload size={17} aria-hidden="true" />{create ? open ? '返回文件选择' : op ? 'Word 上传进度' : '上传 Word' : op ? '新版进度' : '上传新版'}
      </button>
    </div>
    {open && <section className="ac-operation-body" aria-label={create ? 'Word 上传与审核' : '新版与审核'}>
      <ol className="document-operation-steps" aria-label="送审步骤">
        {steps.map((label, index) =>
          <li key={label} aria-current={stage === index ? 'step' : undefined} data-complete={stage > index || undefined}>{label}</li>)}
      </ol>
      <p className="ac-muted">{create ? <>目标分支 <code>{repo.defaultBranch}</code>{editingBase && <> · 基线 <code>{editingBase.slice(0, 8)}</code></>}</> :
        <>当前版 <code>{commit?.slice(0, 8)}</code>{editingBase !== commit && <> · 修订基线 <code>{editingBase.slice(0, 8)}</code></>}</>}{op?.commit && <> · 新版 <code>{op.commit.slice(0, 8)}</code></>}</p>
      {!op && !editing && <>
        <p className="ac-muted">{create ? '选择一个不超过 8 MiB 的 .docx 文件。待审文件会保存到独立分支，审核合入后才进入项目文件列表。' :
          '新版会另外保存。已有读权限的队友可以查看它，当前版本保持原样，直到审核合入。'}</p>
        {officeDraft && file && !conflict && <button type="button" className="button secondary" disabled={busy} onClick={() => {
          setFile(null); setOfficeDraft(false); confirm(false); setNote('');
        }}>放弃这次修订</button>}
        {create ? <div className="upload-pickers document-word-picker">
          <label className="button secondary">{file ? '更换 Word 文件' : '选择 Word 文件'}
            <input type="file" accept=".docx" disabled={busy} onChange={event => {
              const next = event.currentTarget.files?.[0];
              event.currentTarget.value = '';
              if (next) onIncomingFileChange?.(next);
            }} />
          </label>
        </div> : <label>选择新版文件 <input type="file" disabled={busy} onChange={event => {
          setError(''); confirm(false); setOfficeDraft(false);
          const next = event.target.files?.[0] ?? null;
          if (next && next.size > BINARY_CHANGE_MAX_BYTES) {
            event.target.value = ''; setFile(null); setError('文件超过 100 MB，请选择较小的文件。');
          } else setFile(next);
        }} /></label>}
        {file && <label className="ac-check"><input ref={confirmationInput} type="checkbox" checked={confirmed} disabled={busy || conflict} onChange={event => confirm(event.target.checked)} />
          {create ? `确认将「${file.name}」保存为待审文档` : `确认将「${file.name}」保存为「${targetPath.split('/').at(-1)}」的新版`}
        </label>}
        {existingPath && <Link to={`/repo/${repo.id}?${new URLSearchParams({ path: existingPath, view: 'documents' })}`}>打开原文件上传新版</Link>}
        {conflict && <><p role="alert">当前版本有变化。请先确认最新版本，再决定是否上传。</p>
          <Link to={`/repo/${repo.id}?${new URLSearchParams({ path: targetPath, view: 'documents' })}`}>查看当前文件</Link>
          <button className="button secondary" type="button" disabled={busy} onClick={() => run(async () => {
            const current = await currentDocument(prefix, repo.defaultBranch, targetPath);
            if (!current.exists) throw Error('当前版本不再包含此文件。请回到项目选择其他文件。');
            if (officeDraft) { setFile(null); setOfficeDraft(false); }
            setBase(current.commit); setConflict(false); confirm(false);
            setNote(officeDraft ? '已读取最新版本，请在最新原件上重新修订。' : '已读取最新版本，请重新确认上传。');
          })}>{officeDraft ? '丢弃旧修订并读取最新版本' : '使用最新版本重新核对'}</button></>}
        <button className="button primary ac-primary" disabled={busy || !file || !confirmed || conflict} onClick={() => void submit()}>保存待审版本</button>
      </>}
      {editing && officeKind && <Suspense fallback={<p role="status">正在加载编辑器…</p>}>
        <OfficeEditor title={targetPath.split('/').at(-1)!} kind={officeKind} source={editorSource} actionLabel="保存修订草稿"
          onClose={closeEditor} setDirty={setEditorDirty} onSave={async result => {
            setFile(new File([result.original], targetPath.split('/').at(-1)!, { type: result.original.type }));
            setEditing(false); setEditorDirty(false); setOfficeDraft(true); confirm(false); setNote('修订草稿已生成。核对文件后保存待审版本，再建立审核记录。');
          }} />
      </Suspense>}
      {op && <>
        <strong role="status">{pull?.merged ? '已合入' : pull?.state === 'closed' ? '审核已关闭' :
          sent ? '待审核' : op.reviewer ? '审核请求待核对' : pull ? '审核记录已建立' :
            op.pullAttempted ? '审核记录待核对' : op.commit ? '已上传' : '上传结果待核对'}</strong>
        {op.commit && <Link to={`/repo/${repo.id}?${new URLSearchParams({ ref: op.commit, path: targetPath, view: 'documents' })}`}>查看已上传的版本</Link>}
        {op.commit && !op.pullAttempted && !op.pullNumber && repo.pullsEnabled !== false &&
          <><p className="ac-muted">待审版本已保存。建立审核记录后，才可邀请队友。</p>
            <button className="button primary ac-primary" disabled={busy} onClick={() => void createReview()}>建立审核记录</button></>}
        {op.commit && !op.pullAttempted && repo.pullsEnabled === false && <p className="ac-muted">该项目已关闭文件审核，请联系项目负责人。</p>}
        {op.pullNumber && <Link to={`/repo/${repo.id}/pulls/${op.pullNumber}?view=documents`}>查看审核记录 #{op.pullNumber}</Link>}
        {(!op.commit || op.pullAttempted || op.pullNumber) && <button className="button secondary" disabled={busy} onClick={() => void reconcile()}>核对结果</button>}
        {pull?.state === 'open' && !pull.merged && !op.reviewer && canRequest && <>
          <button className="button secondary" disabled={busy} onClick={() => run(() => candidates(pull, 1))}><UserCheck size={20} aria-hidden="true" />选择审核队友</button>
          {!!people.length && <label>审核队友<select value={selected} disabled={busy} onChange={event => select(event.target.value)}>
            <option value="">请选择</option>{people.map(person => <option key={person.id} value={person.id}>{person.name}（{person.login}）</option>)}
          </select></label>}
          {page > 1 && <button className="button secondary" disabled={busy} onClick={() => run(() => candidates(pull, page - 1))}>上一页队友</button>}
          {hasMore && <button className="button secondary" disabled={busy} onClick={() => run(() => candidates(pull, page + 1))}>下一页队友</button>}
          {selected && <button className="button primary ac-primary" disabled={busy} onClick={() => void askReviewer()}>请队友审核</button>}
        </>}
        {sent && <p className="ac-muted">已在审核名单中确认 {op.reviewer?.login}。请在审核记录查看意见。</p>}
        {(pull?.merged || pull?.state === 'closed') && <button className="button secondary" disabled={busy} onClick={() => {
          save(null); setPull(undefined); setSent(false); setPeople([]); setBase(commit ?? ''); confirm(false);
        }}>开始下一轮</button>}
      </>}
      {busy && <p role="status">正在处理…</p>}
      {note && <p role="status">{note}</p>}
      {error && <p className="inline-error" role="alert">{error}</p>}
    </section>}
  </section>;
}
