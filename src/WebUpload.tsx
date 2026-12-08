import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { ChevronRight, FilePlus2, Upload, X } from 'lucide-react';
import type { AutoPrResult, AutoPrState, MeResponse, Repository, WebChangeResult } from '../shared/contracts';
import { EMPTY_WEB_BASE, WEB_ZIP_BYTES, type WebZipFile } from '../shared/web-edit';
import { API, ApiFailure, request } from './api';
import { useDisplayMode } from './DisplayMode';
import { bytes, COUNT_LIMIT, decodeUpload, draftBytes, dropFiles, ignoredPath, lineDiff, previewFiles, readSnapshot, TOTAL_LIMIT, type DraftFile, type PreviewFile } from './web-upload-data';
import './web-upload.css';
import { useNextStep } from './NextStep';
import ResultSummary, { type ResultFact } from './ResultSummary';
import { useOverlayMotion } from './useOverlayMotion';
import { holdOverlayBackground } from './overlay-background';
import { discardUploadDraft, readUploadDraft, saveUploadDraft, uploadDraftKey } from './upload-draft';
import { downloadOnlyDocument } from './document-types';

const DocumentVersionUpload = lazy(() => import('./DocumentVersionUpload'));

type Prepared = { baseBranch: string; baseSha: string; editSha: string; auto: AutoPrState | null; unavailable: string; files: PreviewFile[] };
type PendingWrite = { kind: 'light' | 'professional' | 'direct' | 'reopen' | 'cycle' | 'recover'; branch: string; baseSha: string; editSha: string; time: number };
function Difference({ file }: { file: PreviewFile }) {
  if (file.binary) return <p>二进制文件 · {file.binary.size.toLocaleString()} 字节</p>;
  return <pre className="upload-diff" tabIndex={0} aria-label={`${file.change.path} 修改差异`}>{lineDiff(file.before, file.change.operation === 'delete' ? '' : file.change.content).map((line, index) => <span key={index} className={line.kind}><span className="diff-prefix" aria-hidden="true">{line.kind === 'added' ? '+' : line.kind === 'removed' ? '−' : ' '}</span>{line.text}{'\n'}{line.noNewline && <small className="diff-eof">\ 文件末尾无换行{'\n'}</small>}</span>)}</pre>;
}

export default function WebUpload({ me, repo }: { me: MeResponse; repo: Repository }) {
  const { mode: workspace } = useDisplayMode();
  const [params] = useSearchParams();
  const view = params.get('view');
  const revisionOf = params.get('revisionOf');
  const mode = repo.empty || view === 'code' ? 'professional' : view === 'documents' ? 'light' : workspace;
  const browsingBranch = (params.get('branch') || '').trim();
  const startingBase = mode === 'professional' && !repo.empty && browsingBranch ? browsingBranch : repo.defaultBranch;
  const startsInReview = mode === 'professional' && startingBase !== repo.defaultBranch;
  const nextStep = useNextStep();
  const draftKey = uploadDraftKey(me.mode + ':' + me.giteaUrl, me.user!.id, repo.id);
  const [restored, setRestored] = useState(() => readUploadDraft(draftKey));
  const previewHeading = useRef<HTMLHeadingElement>(null);
  const [workflow, setWorkflow] = useState(restored?.workflow || mode);
  const [open, setOpen] = useState(true), [files, setFiles] = useState<DraftFile[]>(restored?.files || []), [notes, setNotes] = useState<string[]>([]);
  const [wordFile, setWordFile] = useState<File>();
  const [wordBusy, setWordBusy] = useState(false);
  const motion = useOverlayMotion(open), outsidePress = useRef(false);
  const [baseBranch, setBaseBranch] = useState(restored?.baseBranch || startingBase), [newBranch, setNewBranch] = useState(() => restored?.newBranch || `web/review-${crypto.randomUUID().slice(0, 8)}`);
  const [reviewBranch, setReviewBranch] = useState(restored?.reviewBranch ?? startsInReview);
  const direct = workflow === 'professional' && !reviewBranch;
  const targetBase = direct ? repo.defaultBranch : baseBranch;
  const [message, setMessage] = useState(restored?.message || ''), [confirmed, setConfirmed] = useState(false), [reopenConfirmed, setReopenConfirmed] = useState(false);
  const [cycleConfirmed, setCycleConfirmed] = useState(false), [recoverConfirmed, setRecoverConfirmed] = useState(false), [recoverTitle, setRecoverTitle] = useState('');
  const [prepared, setPrepared] = useState<Prepared | null>(null), [busy, setBusy] = useState(''), [error, setError] = useState(''), [conflict, setConflict] = useState(false);
  const [result, setResult] = useState<{ change: WebChangeResult; pullNumber?: number } | null>(null);
  const key = `luojia:pending-upload:${me.user!.id}:${repo.id}`;
  const [pending, setPending] = useState<PendingWrite | null>(() => { try { return JSON.parse(sessionStorage.getItem(key) || 'null'); } catch { return { kind: 'professional', branch: '', baseSha: '', editSha: '', time: 0 }; } });
  const [checkedState, setCheckedState] = useState('');
  const client = useQueryClient(), lock = useRef(false), close = useRef<HTMLButtonElement>(null), folderInput = useRef<HTMLInputElement>(null);
  const current = useRef({ dirty: false, submitting: false });
  const webWrite = me.collaborationFeatures?.webWrite === true;
  const binaryWrite = me.collaborationFeatures?.documentUpload === true;
  const canEdit = repo.permissions.write && !repo.archived && (!repo.empty || webWrite);
  const canUploadWord = workflow === 'light' && revisionOf === null && binaryWrite &&
    me.mode === 'gitea' && !repo.empty && repo.pullsEnabled !== false;
  const hasBinary = files.some(file => !!file.binary);
  const drawerBusy = !!busy || wordBusy;
  current.current = { dirty: files.length > 0 && !result, submitting: drawerBusy };
  useEffect(() => {
    if (!canEdit || result) { discardUploadDraft(draftKey); return; }
    saveUploadDraft(draftKey, { workflow, files, message, baseBranch, newBranch, reviewBranch, savedAt: Date.now() });
  }, [draftKey, canEdit, result, workflow, files, message, baseBranch, newBranch, reviewBranch]);
  useEffect(() => {
    if (!prepared) return;
    const frame = requestAnimationFrame(() => {
      previewHeading.current?.focus({ preventScroll: true });
      previewHeading.current?.scrollIntoView({ block: 'start', behavior: 'instant' });
    });
    return () => cancelAnimationFrame(frame);
  }, [prepared]);
  const remember = (value: PendingWrite | null) => {
    // If the browser cannot retain an uncertain write, do not start that write.
    if (value) sessionStorage.setItem(key, JSON.stringify(value)); else sessionStorage.removeItem(key);
    setPending(value);
  };
  useEffect(() => {
    const unload = (event: BeforeUnloadEvent) => { if (current.current.dirty || current.current.submitting) { event.preventDefault(); event.returnValue = ''; } };
    const leave = (event: MouseEvent) => {
      const link = (event.target as HTMLElement).closest?.('a[href]');
      if (link && link.getAttribute('target') !== '_blank' && current.current.dirty && !window.confirm('草稿仅暂存在当前标签页，刷新页面或退出登录后会清除。确认离开？')) { event.preventDefault(); event.stopPropagation(); }
    };
    window.addEventListener('beforeunload', unload); document.addEventListener('click', leave, true);
    return () => { window.removeEventListener('beforeunload', unload); document.removeEventListener('click', leave, true); };
  }, []);
  useEffect(() => {
    if (!motion.present || !canEdit) return;
    const previous = document.activeElement as HTMLElement | null;
    const background = document.getElementById('root'), release = holdOverlayBackground(background ? [background] : []);
    close.current?.focus();
    const handler = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !current.current.submitting) setOpen(false);
      if (event.key !== 'Tab') return;
      const controls = close.current?.closest('[role="dialog"]')?.querySelectorAll<HTMLElement>('a[href],button:not(:disabled),input:not(:disabled),textarea:not(:disabled),select:not(:disabled),[tabindex="0"]');
      const visible = Array.from(controls || []).filter(e => e.getClientRects().length > 0);
      if (!visible.length) return;
      const first = visible[0], last = visible[visible.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', handler);
    return () => { release(); document.removeEventListener('keydown', handler); if (previous?.isConnected) previous.focus(); };
  }, [motion.present, canEdit]);
  const invalidate = () => { setPrepared(null); setConfirmed(false); setCycleConfirmed(false); setRecoverConfirmed(false); setReopenConfirmed(false); setResult(null); setError(''); setConflict(false); };
  const changeFile = (id: string, value: Partial<DraftFile>) => { invalidate(); setFiles(items => items.map(file => file.key === id ? { ...file, ...value } : file)); };
  async function addFiles(selected: File[]) {
    if (selected.length === 1 && /\.zip$/i.test(selected[0].name) && webWrite) return addZip(selected[0]);
    if (lock.current) return;
    if (canUploadWord && selected.some(file => /\.docx$/i.test(file.name))) {
      if (selected.length !== 1 || selected[0].webkitRelativePath?.includes('/')) {
        setNotes(['请单独选择一份 Word 文件，将它上传到项目根目录。']);
        return;
      }
      setWordFile(selected[0]); setNotes([]); setError('');
      return;
    }
    lock.current = true; setBusy('正在检查文件…'); setError('');
    const accepted: DraftFile[] = [], feedback: string[] = [];
    try {
      for (const file of selected) {
        const path = file.webkitRelativePath || file.name;
        if (ignoredPath(path)) { feedback.push(`已跳过缓存：${path}`); continue; }
        if (workflow === 'light' && downloadOnlyDocument(path)) {
          feedback.push(`${file.name} 暂不能在文档协作中提交审核。请选择 UTF-8 文本文件。`);
          continue;
        }
        try { accepted.push(await decodeUpload(file, path)); } catch (failure) { feedback.push(failure instanceof Error ? failure.message : '无法读取文件'); }
      }
      if (files.length + accepted.length > COUNT_LIMIT) throw Error('一次最多 8 个文件，请减少选择后重新添加。');
      if ([...files, ...accepted].reduce((n, file) => n + draftBytes(file), 0) > TOTAL_LIMIT) throw Error('文件总内容超过 192 KiB，请缩小范围。');
      invalidate(); setFiles(items => [...items, ...accepted]); setNotes(feedback);
    } catch (failure) { setError(failure instanceof Error ? failure.message : '无法添加文件'); setNotes(feedback); }
    finally { lock.current = false; setBusy(''); }
  }
  async function addZip(file: File) {
    if (lock.current || pending || !webWrite) return;
    lock.current = true; setBusy('正在检查 ZIP 文件…'); setError(''); setNotes([]);
    try {
      if (file.size > WEB_ZIP_BYTES) throw Error('ZIP 压缩包不能超过 256 KiB。');
      const { files: entries } = await request<{ files: WebZipFile[] }>(`${API}/repos/${repo.id}/zip-preview`, undefined, {
        method: 'POST', headers: { 'Content-Type': 'application/zip', 'X-CSRF-Token': me.csrfToken }, body: file,
      });
      const binary = entries.filter(entry => entry.contentBase64 !== undefined);
      if (binary.length && (!binaryWrite || workflow !== 'professional' || repo.empty)) {
        throw Error(`以下文件需要已初始化项目的代码协作二进制上传能力：${binary.map(entry => entry.path).join('、')}。可改用 Git 提交。`);
      }
      const accepted = entries.map((entry): DraftFile => ({
        key: crypto.randomUUID(), path: entry.path, content: entry.text ?? '', remove: false,
        ...(entry.contentBase64 !== undefined && { binary: { size: entry.bytes, contentBase64: entry.contentBase64 } }),
      }));
      if (files.length + accepted.length > COUNT_LIMIT || [...files, ...accepted].reduce((n, item) => n + draftBytes(item), 0) > TOTAL_LIMIT) throw Error('草稿与 ZIP 合计最多 8 个文件，总内容 192 KiB。');
      if (workflow === 'light' && accepted.some(entry => downloadOnlyDocument(entry.path))) throw Error('ZIP 包含文档协作暂不支持的文件类型，请切换到代码协作。');
      invalidate();
      setFiles(items => [...items, ...accepted]);
      if (binary.length) setReviewBranch(true);
      setNotes([binary.length ? '已读取 ZIP 清单，二进制文件将随文本一起提交到独立分支。' : '已读取 ZIP 文件。请核对路径和差异后确认提交。']);
    } catch (failure) { setError(failure instanceof Error ? failure.message : '无法读取 ZIP 文件。'); }
    finally { lock.current = false; setBusy(''); }
  }
  async function prepare(refresh = false, inspectOnly = false) {
    if (lock.current || pending) return;
    lock.current = true; setBusy('正在读取固定版本并核对差异…'); setPrepared(null); setError(''); setConfirmed(false); setCycleConfirmed(false); setRecoverConfirmed(false); setReopenConfirmed(false);
    try {
      let auto: AutoPrState | null = null, unavailable = '';
      if (workflow === 'light') {
        try { auto = await request<AutoPrState>(`${API}/repos/${repo.id}/auto-pr`); }
        catch (failure) { if (failure instanceof ApiFailure && failure.code === 'AUTO_PR_DISABLED') unavailable = failure.message; else throw failure; }
      }
      if (revisionOf !== null && (workflow !== 'light' || (auto?.state !== 'open' && auto?.state !== 'closed') || String(auto.pull?.number) !== revisionOf)) {
        throw Error('当前上传草稿与原审核不匹配，未提交任何修改。请返回审核页核对。');
      }
      const base = repo.empty ? { sha: EMPTY_WEB_BASE, entries: new Map() } : await readSnapshot(repo, targetBase);
      // A new review cycle must start from current main, never from the old merged draft tree.
      const edit = auto?.draftSha && !auto.pull?.merged ? await readSnapshot(repo, auto.draftSha) : base;
      let next = inspectOnly ? [] : await previewFiles(repo, edit.sha, edit.entries, files);
      if (refresh && prepared) next = next.map(file => ({ ...file, conflict: !!file.binary && edit.sha !== prepared.editSha || prepared.files.find(old => old.key === file.key)?.before !== file.before || prepared.files.find(old => old.key === file.key)?.change.operation !== file.change.operation }));
      setPrepared({ baseBranch: targetBase, baseSha: base.sha, editSha: edit.sha, auto, unavailable, files: next }); setConflict(false);
    } catch (failure) { setError(failure instanceof Error ? failure.message : '无法读取基线'); }
    finally { lock.current = false; setBusy(''); }
  }
  function writeFailure(failure: unknown) {
    const code = failure instanceof ApiFailure ? failure.code || '' : '';
    const disabledBeforeWrite = ['WEB_WRITE_DISABLED', 'AUTO_PR_DISABLED', 'AUTO_PR_APPEND_UNAVAILABLE', 'GIT_RUNTIME_UNAVAILABLE'].includes(code);
    const uncertain = !(failure instanceof ApiFailure) || failure.status >= 500 && !disabledBeforeWrite || /UNKNOWN|UNCERTAIN/.test(code) || ['BRANCH_EXISTS', 'WRITE_CONFLICT'].includes(code);
    if (!uncertain) remember(null);
    setError((uncertain ? '结果待核对：请检查原分支与审核，不要重复提交。\n' : '') + (failure instanceof Error ? failure.message : '连接中断'));
    if (failure instanceof ApiFailure && ['STALE_BASE', 'STALE_DRAFT', 'AUTO_PR_CHANGED'].includes(code)) { setConflict(true); setConfirmed(false); setCycleConfirmed(false); setRecoverConfirmed(false); }
    if (failure instanceof ApiFailure && [401, 403, 404].includes(failure.status)) setConfirmed(false);
  }
  async function submit() {
    if (lock.current || pending || !canSubmit || !prepared || !prepared.files.length) return;
    lock.current = true; setBusy('正在提交，请勿重复操作…'); setError('');
    try {
      let completedPull: number | undefined;
      let completionFacts: ResultFact[] | undefined;
      const cycle = workflow === 'light' && prepared.auto?.state === 'closed' && prepared.auto.pull?.merged;
      const target = direct ? prepared.baseBranch : workflow === 'light' ? prepared.auto!.branch : newBranch;
      remember({ kind: direct ? 'direct' : workflow === 'light' ? cycle ? 'cycle' : 'light' : 'professional', branch: target, baseSha: prepared.baseSha, editSha: prepared.editSha, time: Date.now() });
      const common = { baseBranch: prepared.baseBranch, baseSha: prepared.baseSha, message: message.trim(), files: prepared.files.map(file => file.change) };
      const options = (body: unknown): RequestInit => ({ method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': me.csrfToken }, body: JSON.stringify(body) });
      if (workflow === 'light') {
        const value = await request<AutoPrResult>(`${API}/repos/${repo.id}/auto-pr${cycle ? '/cycle' : ''}`, undefined, options({ ...common, draftSha: prepared.auto!.draftSha, ...(cycle ? { number: prepared.auto!.pull!.number, confirm: true } : {}) }));
        if (!value.change?.commitSha || value.change.branch !== prepared.auto!.branch || value.pull?.headSha !== value.change.commitSha || cycle && value.pull.number === prepared.auto!.pull!.number) throw Error('返回结果不完整，请核对原审核。');
        setResult({ change: value.change, pullNumber: value.pull.number });
        completedPull = value.pull.number;
        completionFacts = [{ label: '项目', value: repo.owner + '/' + repo.name }, { label: '审核分支', value: value.change.branch }, { label: '提交版本', value: <code title={value.change.commitSha}>{value.change.commitSha.slice(0, 8)}</code> }, { label: '修改审核', value: '#' + value.pull.number }];
      } else {
        const path = prepared.baseSha === EMPTY_WEB_BASE ? 'changes/initial' : hasBinary ? 'binary-changes' : direct ? 'changes/default-branch' : 'changes';
        const payload = hasBinary ? { ...common, newBranch, confirm: true, files: prepared.files.map(file => {
          const change = file.change;
          if (change.operation === 'delete') return change;
          const contentBase64 = file.binary?.contentBase64 ?? btoa(String.fromCharCode(...new TextEncoder().encode(change.content)));
          return { operation: change.operation, path: change.path, contentBase64 };
        }) } : { ...common, ...(direct ? { confirm: true } : { newBranch }) };
        const value = await request<WebChangeResult>(`${API}/repos/${repo.id}/${path}`, undefined, options(payload));
        if (!/^[a-f0-9]{40}$/.test(value.commitSha) || value.branch !== target || value.baseSha !== prepared.baseSha) throw Error('返回结果不完整，请核对目标分支。');
        setResult({ change: value });
      }
      remember(null); setConfirmed(false);
      if (workflow === 'light' && completedPull) { const appended = prepared.auto?.state === 'open'; const upstream = repo.fork && repo.parentId ? { title: '修改已保存在个人 Fork', summary: `副本内审核 #${completedPull} 已保存，修改尚未发回原项目。`, next: '核对原项目目标分支，创建跨项目 PR；不会自动提交或合并。', primary: { label: '向原项目发起 PR', to: `/repo/${repo.parentId}/forks?${new URLSearchParams({ forkId: String(repo.id), head: prepared.auto!.branch })}` }, secondary: { label: `查看副本内审核 #${completedPull}`, to: `/repo/${repo.id}/pulls/${completedPull}` } } : null; const shown = nextStep.offer({ ...(upstream || { title: appended ? '修改已追加' : cycle ? '新一轮审核已创建' : '上传已完成', summary: `审核 #${completedPull} 已${appended ? '更新' : '创建'}，修改尚未合并到主分支。${cycle ? `旧审核 #${prepared.auto!.pull!.number} 保持已合并。` : ''}`, next: '打开审核记录，核对本次修改并请同伴阅读和评论。再次上传会继续更新同一个未关闭的审核。', primary: { label: `查看审核 #${completedPull}`, to: `/repo/${repo.id}/pulls/${completedPull}` }, secondary: { label: '继续上传文件', run: newDraft } }), facts: completionFacts }); if (shown) setOpen(false); }
      for (const name of ['repos', 'workspace', 'repo', 'collaboration', 'tree', 'file', 'repository-refs']) void client.invalidateQueries({ queryKey: [name] });
    } catch (failure) { writeFailure(failure); }
    finally { lock.current = false; setBusy(''); }
  }
  async function reconcile() {
    if (!pending || lock.current) return;
    lock.current = true; setBusy('正在核对原目标…');
    try {
      if (pending.kind !== 'professional' && pending.kind !== 'direct') {
        const state = await request<AutoPrState>(`${API}/repos/${repo.id}/auto-pr`);
        setCheckedState(`原审核状态：${state.state}；草稿：${state.draftSha || '无'}${state.pull ? `；PR #${state.pull.number}` : ''}。请在项目中核对内容，当前页面不会自动重发。`);
      } else {
        const snapshot = await readSnapshot(repo, pending.branch);
        setCheckedState(`目标分支当前版本：${snapshot.sha}。读取到分支不代表本次全部文件已成功提交，请核对提交历史。`);
      }
    } catch (failure) { setCheckedState('仍无法核对：' + (failure instanceof Error ? failure.message : '请稍后再读')); }
    finally { lock.current = false; setBusy(''); }
  }
  async function reopen() {
    if (!prepared?.auto?.pull || !prepared.auto.draftSha || !reopenConfirmed || lock.current || pending) return;
    lock.current = true; setBusy('正在重新打开原审核…'); setError('');
    try {
      remember({ kind: 'reopen', branch: prepared.auto.branch, baseSha: prepared.baseSha, editSha: prepared.auto.draftSha, time: Date.now() });
      const state = await request<AutoPrState>(`${API}/repos/${repo.id}/auto-pr/reopen`, undefined, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': me.csrfToken }, body: JSON.stringify({ number: prepared.auto.pull.number, baseBranch, baseSha: prepared.baseSha, draftSha: prepared.auto.draftSha, confirm: true }) });
      if (state.state !== 'open' || state.pull?.number !== prepared.auto.pull.number || state.draftSha !== prepared.auto.draftSha) throw Error('重新打开结果待核对。');
      remember(null); setPrepared(null); setConfirmed(false); setReopenConfirmed(false); setNotes(['原审核已重新打开。请重新核对差异，再单独提交上传。']);
    } catch (failure) { writeFailure(failure); }
    finally { lock.current = false; setBusy(''); }
  }
  async function recover() {
    if (!prepared?.auto || prepared.auto.state !== 'orphaned' || prepared.auto.pull || !prepared.auto.draftSha || !recoverConfirmed || !recoverTitle.trim() || me.mode !== 'gitea' || conflict || /[\r\n\x00-\x1f\x7f]/.test(recoverTitle) || lock.current || pending) return;
    lock.current = true; setBusy('正在为已有草稿恢复审核…'); setError('');
    try {
      const previous = prepared.auto;
      remember({ kind: 'recover', branch: previous.branch, baseSha: prepared.baseSha, editSha: previous.draftSha!, time: Date.now() });
      const state = await request<AutoPrState>(`${API}/repos/${repo.id}/auto-pr/recover`, undefined, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': me.csrfToken }, body: JSON.stringify({ baseBranch, baseSha: prepared.baseSha, draftSha: previous.draftSha, title: recoverTitle.trim(), confirm: true }) });
      if (state.state !== 'open' || !state.pull?.number || state.draftSha !== previous.draftSha || state.branch !== previous.branch || state.pull.headSha !== previous.draftSha) throw Error('恢复结果待核对。');
      remember(null); setPrepared(null); setConfirmed(false); setRecoverConfirmed(false); setNotes([`已有草稿已恢复为审核 #${state.pull.number}。本页选择的文件尚未上传，请重新核对差异后再提交。`]);
      for (const name of ['workspace', 'collaboration']) void client.invalidateQueries({ queryKey: [name] });
    } catch (failure) { writeFailure(failure); }
    finally { lock.current = false; setBusy(''); }
  }
  function newDraft() {
    if (pending || drawerBusy || (current.current.dirty || wordFile) && !window.confirm('新建草稿会清除本页尚未提交的文件，确认继续？')) return;
    discardUploadDraft(draftKey); setRestored(null); setWorkflow(mode); setFiles([]); setNotes([]); setMessage(''); setBaseBranch(startingBase); setNewBranch(`web/review-${crypto.randomUUID().slice(0, 8)}`);
    setWordFile(undefined);
    invalidate(); setReviewBranch(startsInReview); setReopenConfirmed(false); setRecoverTitle(''); setOpen(true);
  }
  if (!canEdit) return <p role="alert">
    {repo.archived ? '归档项目不能网页修改。' : !repo.permissions.write ? '上传和网页修改需要项目写入权限。' : '当前环境未开放网页首次提交。'}
    {repo.empty && !repo.archived && repo.permissions.write && me.mode === 'gitea' && repo.htmlUrl && <> <a className="text-link" href={repo.htmlUrl} target="_blank" rel="noreferrer">在 Gitea 中完成首次上传</a></>}
  </p>;
  const auto = prepared?.auto;
  const stage = result ? 3 : conflict || prepared?.files.some(file => file.conflict) ? 1 : prepared ? 2 : files.length ? 1 : 0;
  const cycle = auto?.state === 'closed' && auto.pull?.merged;
  const canSubmit = !!prepared && !prepared.unavailable && prepared.files.length > 0 && confirmed && message.trim().length > 0 && !/[\r\n\x00-\x1f\x7f]/.test(message) && !pending && !conflict && !prepared.files.some(file => file.conflict) && me.mode === 'gitea' && (!hasBinary || binaryWrite && !direct && prepared.baseSha !== EMPTY_WEB_BASE) && (workflow === 'professional' || !!auto && (cycle ? cycleConfirmed : auto.state !== 'closed' && auto.state !== 'orphaned' && (auto.state !== 'open' || auto.appendSupported)));
  const requestedDraft = mode === 'light' ? '新建文档送审草稿' : '新建代码提交草稿';
  return <>
    {revisionOf && <p className="collab-notice">为审核 #{revisionOf} 上传修订。 <Link to={`/repo/${repo.id}/pulls/${encodeURIComponent(revisionOf)}`}>返回审核进度</Link></p>}
    <div className="upload-page-summary"><h2>网页修改</h2><p>本次草稿使用{workflow === 'light' ? '文档协作，提交给小组审核。' : direct ? `代码协作，提交到默认分支 ${repo.defaultBranch}。` : '代码协作，提交到独立新分支。'}切换顶栏模式不会改变这份草稿的目标。</p><button className="button primary" onClick={() => setOpen(true)}>继续编辑文件</button> <button className="button secondary" disabled={!!pending || !!busy} onClick={newDraft}>{view ? requestedDraft : '按当前模式新建草稿'}</button></div>
    {motion.present && createPortal(<div className="upload-overlay overlay-motion" data-state={motion.state} onPointerDown={event => { outsidePress.current = event.target === event.currentTarget; }} onClick={event => { if (event.target === event.currentTarget && outsidePress.current && !current.current.submitting) setOpen(false); outsidePress.current = false; }}><section className="upload-drawer overlay-slide-right" role="dialog" aria-modal="true" aria-labelledby="upload-title"><header className="upload-heading"><div><h2 id="upload-title">上传与网页修改</h2><p><code>{repo.owner}/{repo.name}</code> · {workflow === 'light' ? '文档协作' : '代码协作'}</p></div><button className="icon-button" ref={close} disabled={drawerBusy} onClick={() => setOpen(false)} aria-label="收起上传面板"><X size={20} /></button></header>
      <div className="upload-body">{workflow === 'light' && <ol className="upload-progress" aria-label="上传进度">{['选择文件', '核对差异', '提交审核'].map((label, i) => <li key={label} aria-current={stage === i ? 'step' : undefined}><span>{i < stage ? '✓' : i + 1}</span>{label}</li>)}</ol>}
        <p className="upload-budget">{workflow === 'light' ?
          canUploadWord ? '支持文本送审，也可直接上传一份 Word（.docx）。已有文档请从文件页修订或上传新版。' :
          '当前可送审文本文件（如 TXT、Markdown、CSV）。Word、PDF 和 PPT 的新版可从对应文件页送审（需项目权限）。' :
          '最多 8 个文本文件，单个 48 KiB。请勿上传密码或密钥。'}</p><details className="upload-limits"><summary>支持的文件与大小限制</summary><p>文本总内容 192 KiB。最多 8 个文件，单个 48 KiB，须为 UTF-8。{canUploadWord && 'Word 每次单独上传一份，最大 8 MiB。'}{webWrite && 'ZIP 压缩包最大 256 KiB。'}{binaryWrite && workflow === 'professional' && !repo.empty && 'ZIP 中的二进制文件随独立分支提交。'}符号链接、子模块和工作流配置请通过 Git 管理。请勿上传密码或密钥。</p></details>
        {view && mode !== workflow && !result && <p className="collab-notice">当前继续使用原草稿的提交方式。 <button type="button" className="text-link" disabled={!!busy || !!pending} onClick={newDraft}>{requestedDraft}</button></p>}
        {repo.empty && (view === 'documents' || (!view && workspace === 'light')) && <p className="collab-notice">空项目需要先提交一个文本文件（如 README.md），之后即可上传 Word 并送审。</p>}
        {me.mode === 'demo' && <p className="collab-notice">示例环境可选择文件、编辑并预览差异；真实提交未启用，不会创建分支或审核。</p>}
        <a className="text-link" href={`/help?topic=${pending ? 'uncertain' : conflict ? 'conflicts' : workflow === 'light' ? 'light-upload' : 'professional-upload'}&repo=${repo.id}`} target="_blank" rel="noopener noreferrer">上传说明与排障（新标签页）</a>
        {pending && <section className="upload-warning" role="alert"><h3>上次操作的结果待核对</h3><p>目标 <code>{pending.branch}</code>。当前页面已锁定重复提交，刷新或切换模式不会自动重发。</p><button className="button secondary" disabled={!!busy} onClick={reconcile}>核对原目标状态</button><Link to={`/repo/${repo.id}/pulls`}>查看审核列表</Link><Link to={`/repo/${repo.id}/commits?ref=${encodeURIComponent(pending.branch)}`}>查看目标提交</Link>{checkedState && <p>{checkedState}</p>}</section>}
        {restored && !result && (files.length > 0 || message) && <div className="upload-draft-restored" role="status"><span>已恢复当前标签页中的未提交草稿 · {files.length} 个文件。请重新核对差异。<small>刷新页面或退出登录后会清除；未保存为长期浏览器记录。</small></span><button type="button" className="text-link" disabled={!!busy || !!pending} onClick={newDraft}>丢弃草稿</button></div>}
        <div className="upload-workspace" data-workflow={workflow}><div className="upload-editor">
        {canUploadWord && !result && !pending && <Suspense fallback={<p role="status">正在加载 Word 上传…</p>}>
          <DocumentVersionUpload key={draftKey} me={me} repo={repo} incomingFile={wordFile} onIncomingFileChange={setWordFile} onBusyChange={setWordBusy} />
        </Suspense>}
        {!result && <fieldset className="upload-fields" disabled={!!busy || !!pending}>
          <div className="upload-dropzone" onDragOver={event => event.preventDefault()} onDrop={event => { event.preventDefault(); if (!busy && !pending) void dropFiles(event.dataTransfer).then(addFiles).catch(failure => setError(failure.message)); }}><Upload size={24} aria-hidden="true" /><strong>拖入文件或文件夹</strong><div className="upload-pickers"><label className="button secondary">选择文件<input type="file" multiple aria-label="选择上传文件" onChange={event => { void addFiles(Array.from(event.currentTarget.files || [])); event.currentTarget.value = ''; }} /></label><label className="button secondary">选择文件夹<input type="file" multiple aria-label="选择上传文件夹" ref={element => { folderInput.current = element; element?.setAttribute('webkitdirectory', ''); }} onChange={event => { void addFiles(Array.from(event.currentTarget.files || [])); event.currentTarget.value = ''; }} /></label>{webWrite && <label className="button secondary">选择 ZIP 压缩包<input type="file" accept=".zip,application/zip" aria-label="选择 ZIP 压缩包" onChange={event => { const file = event.currentTarget.files?.[0]; if (file) void addZip(file); event.currentTarget.value = ''; }} /></label>}</div>{workflow === 'professional' && <small>选择普通文件夹时自动跳过 node_modules、__pycache__、.DS_Store 和 .git。</small>}</div>
          <div className="upload-file-actions"><button type="button" className="text-link" onClick={() => { if (files.length >= 8) { setError('一次最多 8 个文件。'); return; } invalidate(); setFiles(items => [...items, { key: crypto.randomUUID(), path: '', content: '', remove: false, editing: true }]); }}><FilePlus2 size={15} />新增文本文件</button><button type="button" className="text-link" onClick={() => { if (files.length >= 8) { setError('一次最多 8 个文件。'); return; } invalidate(); setFiles(items => [...items, { key: crypto.randomUUID(), path: '', content: '', remove: true }]); }}>添加删除项</button><span>{files.length}/8 个文件</span></div>
          {files.map((file, index) => <section className="upload-file" key={file.key}><div className="upload-file-path"><label>文件路径 {index + 1}<input value={file.path} placeholder={workflow === 'light' ? '例如：报告/访谈提纲.txt' : '例如：src/main.py'} onChange={event => changeFile(file.key, { path: event.target.value })} /></label><button type="button" className="text-link" aria-label={`移除文件 ${index + 1}`} onClick={() => { invalidate(); setFiles(items => items.filter(item => item.key !== file.key)); }}>移除</button></div>{file.remove ? <p className="upload-delete">将删除此文件；提交前会读取现有内容供你核对。</p> : file.binary ? <p>二进制文件 · {file.binary.size.toLocaleString()} 字节</p> : <details className="upload-editor" open={workflow === 'professional' || file.editing ? true : undefined}><summary>查看或编辑文件内容</summary><label>文件内容 {index + 1}<textarea aria-label={`文件内容 ${index + 1}`} rows={5} value={file.content} spellCheck={false} onChange={event => changeFile(file.key, { content: event.target.value })} /><small>{bytes(file.content).toLocaleString()} 字节</small></label></details>}</section>)}
          {workflow === 'professional' && <><p> {browsingBranch && !repo.empty && <>当前浏览分支 <code>{browsingBranch}</code>。 </>}{repo.empty ? '首次提交将初始化' : reviewBranch ? '以此分支为基线' : '将直接写入默认分支'} <code>{targetBase}</code>。</p>{!repo.empty && <label className="upload-check"><input type="checkbox" checked={reviewBranch} disabled={hasBinary} onChange={event => { invalidate(); setReviewBranch(event.target.checked); }} />使用独立分支提交审核</label>}
            {reviewBranch && <div className="upload-target"><label>基线分支<input value={baseBranch} onChange={event => { invalidate(); setBaseBranch(event.target.value); }} /></label><label>新分支名称<input value={newBranch} onChange={event => { invalidate(); setNewBranch(event.target.value); }} /></label></div>}</>}
          <>{workflow === 'light' && files.length > 0 && !result && !pending && <p className="upload-next-hint" role="status">{busy || (conflict || prepared?.files.some(file => file.conflict) ? '版本已变化，请先处理冲突并重新核对。' : prepared ? '请确认目标版本、文件差异和提交说明，再勾选确认。' : '文件已准备好。填写说明后，点击“核对文件差异”。')}</p>}</><label>提交说明<input value={message} maxLength={workflow === 'light' ? 200 : 500} onChange={event => { setMessage(event.target.value); setConfirmed(false); }} placeholder="简要说明这次修改" /></label>
          <button className="button secondary" type="button" onClick={() => void prepare(false)} disabled={!files.length || conflict}>核对文件差异<ChevronRight size={15} /></button>
          {workflow === 'light' && me.mode === 'gitea' && !files.length && <button className="text-link" type="button" onClick={() => void prepare(false, true)}>检查已有草稿与审核</button>}
        </fieldset>}
        </div><div className="upload-review">
        {!prepared && !result && !error && !pending && <section className="upload-preview-empty"><h3>核对差异</h3><p>文件准备好后，点击“核对文件差异”。这里会显示实际差异与提交限制。</p></section>}
        {notes.length > 0 && <details className="upload-notes" open><summary>文件处理提示（{notes.length}）</summary><ul>{notes.map((note, index) => <li key={index}>{note}</li>)}</ul></details>}
        {error && <p className="upload-warning" role="alert">{error}</p>}{busy && <p role="status">{busy}</p>}
        {conflict && !pending && <button className="button secondary" disabled={!!busy} onClick={() => void prepare(true)}>读取最新版本并重新核对</button>}
        {prepared && !result && <section className="upload-preview" aria-labelledby="upload-preview-title"><h3 ref={previewHeading} id="upload-preview-title" tabIndex={-1} aria-describedby="upload-preview-status">提交前核对</h3><p id="upload-preview-status" className="upload-review-status" role="status">{prepared.files.length ? `已生成 ${prepared.files.length} 个文件的差异。${prepared.files.some(file => file.conflict) ? '存在版本冲突，请逐项处理。' : '请阅读下方差异并确认目标版本。'}` : '已读取当前审核状态，尚未上传文件。'}</p><ResultSummary label="提交核对摘要" items={[
            { label: workflow === 'light' ? '审核目标' : '基线分支', value: prepared.baseBranch },
            { label: '变更文件', value: prepared.files.length + ' 个 · ' + (['create', 'update', 'delete'] as const).map(operation => ({ create: '新增', update: '修改', delete: '删除' })[operation] + ' ' + prepared.files.filter(file => file.change.operation === operation).length).join(' / ') },
            { label: '提交说明', value: message.trim() || '尚未填写' },
            { label: '提交方式', value: workflow === 'light' ? '自动创建或更新审核' : direct ? '直接写入默认分支' : '保存到独立分支，随后创建 PR' },
          ]} />{workflow === 'professional' && reviewBranch && <div className="upload-branch-flow" aria-label="提交分支流向"><span><small>基线</small><code>{prepared.baseBranch}</code></span><ChevronRight size={20} aria-hidden="true" /><span><small>本次提交的独立分支</small><code>{newBranch}</code></span><strong>待创建 PR</strong></div>}<details className="upload-version" open={workflow === 'professional' ? true : undefined}><summary>查看提交版本</summary><p className="upload-sha"><code>{prepared.baseBranch}</code> · <code>{prepared.baseSha}</code>{prepared.editSha !== prepared.baseSha && <><br />草稿版本 <code>{prepared.editSha}</code></>}</p></details>{prepared.unavailable && <div className="collab-notice"><p>{prepared.unavailable}</p><p>你仍可查看差异；本次不会提交修改。</p></div>}{auto?.state === 'open' && <p className="collab-notice">追加到原审核 #{auto.pull?.number}，不创建新审核。{!auto.appendSupported && '当前环境不支持安全追加，请在项目「更多」中打开 Gitea 处理。'}</p>}{auto?.state === 'orphaned' && !auto.pull && !!auto.draftSha && <section className="upload-warning upload-lifecycle" aria-label="恢复已有草稿审核"><h4>已有草稿还没有审核记录</h4><p>先查看已有草稿，再单独为它创建审核。本页选择的文件会保留，恢复后仍需重新核对并提交。</p>{auto.draftSha && <a className="text-link" href={`/repo/${repo.id}?ref=${auto.draftSha}`} target="_blank" rel="noopener noreferrer">查看已有草稿（新窗口）</a>}<label>恢复审核标题<input maxLength={200} value={recoverTitle} disabled={!!pending || !!busy} onChange={event => { setRecoverTitle(event.target.value); setRecoverConfirmed(false); }} placeholder="简要说明已有草稿的用途" /></label><label className="upload-check"><input type="checkbox" checked={recoverConfirmed} disabled={!!pending || !!busy || !auto.draftSha} onChange={event => setRecoverConfirmed(event.target.checked)} />确认仅为已有草稿创建审核，不上传本页文件</label><button className="button secondary" disabled={!recoverConfirmed || !recoverTitle.trim() || /[\r\n\x00-\x1f\x7f]/.test(recoverTitle) || !auto.draftSha || !!pending || !!busy} onClick={() => void recover()}>恢复已有草稿的审核</button></section>}{auto?.state === 'closed' && <section className="upload-warning"><p>{auto.pull?.merged ? `原审核 #${auto.pull.number} 已合并。本次修改以当前主分支为基线，开始下一轮后会创建新审核，旧记录保留。` : '原审核已关闭，上传不会自动重新打开它。'}</p>{auto.pull?.merged && <label className="upload-check"><input type="checkbox" checked={cycleConfirmed} disabled={!!pending || !!busy} onChange={event => setCycleConfirmed(event.target.checked)} />确认开始新一轮审核，保留原审核记录</label>}{auto.pull && !auto.pull.merged && auto.draftSha && <><label className="upload-check"><input type="checkbox" checked={reopenConfirmed} disabled={!!pending || !!busy} onChange={event => setReopenConfirmed(event.target.checked)} />确认仅重新打开原审核 #{auto.pull.number}，不上传文件</label><button className="button secondary" disabled={!reopenConfirmed || !!pending || !!busy} onClick={() => void reopen()}>重新打开原审核</button></>}</section>}
          {prepared.files.map(file => <article key={file.key} className="upload-preview-file"><h4><code>{file.change.path}</code><span>{({ create: '新增', update: '修改', delete: '删除' })[file.change.operation]}</span></h4>{file.conflict && <div className="upload-conflict"><p>该文件的现有版本已变化，请明确选择；选完后仍需重新确认提交。</p><button className="button secondary" disabled={!!pending || !!busy} onClick={() => { setFiles(items => items.filter(item => item.key !== file.key)); setPrepared(value => value ? { ...value, files: value.files.filter(item => item.key !== file.key) } : null); setConfirmed(false); }}>保留现有版本</button><button className="button secondary" disabled={!!pending || !!busy} onClick={() => { setPrepared(value => value ? { ...value, files: value.files.map(item => item.key === file.key ? { ...item, conflict: false } : item) } : null); setConfirmed(false); }}>采用本次上传</button></div>}<Difference file={file} /></article>)}
          <label className="upload-check"><input type="checkbox" checked={confirmed} disabled={!!busy || !!pending || conflict || !prepared.files.length || prepared.files.some(file => file.conflict)} onChange={event => setConfirmed(event.target.checked)} />我已核对以上文件、差异及目标版本，确认提交{workflow === 'light' ? '审核' : direct ? `到 ${prepared.baseBranch}` : '到新分支'}</label><button className="button primary" disabled={!canSubmit || !!busy || !prepared.files.length || !!result} onClick={() => void submit()}>{workflow === 'light' ? cycle ? '开始新一轮并提交审核' : '上传文件并提交审核' : direct ? `提交到 ${prepared.baseBranch}` : '提交到新分支'}</button>
        </section>}
        {result && <section className="upload-success" role="status"><h3>提交已完成</h3><ResultSummary label="提交结果" items={[{ label: '提交分支', value: result.change.branch }, { label: '提交版本', value: <code title={result.change.commitSha}>{result.change.commitSha.slice(0, 8)}</code> }, ...(!direct ? [{ label: '修改审核', value: result.pullNumber ? '#' + result.pullNumber : '尚未创建（下一步）' }] : [])]} />{direct ? <Link className="button primary" to={`/repo/${repo.id}?view=documents&browse=1`}>在文档协作查看</Link> : <Link className="button primary" to={result.pullNumber ? `/repo/${repo.id}/pulls/${result.pullNumber}` : `/repo/${repo.id}/pulls/new?${new URLSearchParams({ base: baseBranch, head: result.change.branch, title: message })}`}>{result.pullNumber ? `查看审核 #${result.pullNumber}` : '继续创建修改审核'}</Link>}<Link className="text-link" to={`/repo/${repo.id}?ref=${result.change.commitSha}`}>{workflow === 'light' ? '查看本次文件' : '查看本次代码'}</Link>{repo.fork && repo.parentId && <Link className="button secondary" to={`/repo/${repo.parentId}/forks?${new URLSearchParams({ forkId: String(repo.id), head: result.change.branch })}`}>向原项目发起 PR</Link>}</section>}
      </div></div></div></section></div>, document.body)}
  </>;
}
