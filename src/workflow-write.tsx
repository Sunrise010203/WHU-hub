import { useEffect, useRef, useState } from 'react';
import type { MeResponse } from '../shared/contracts';
import type { MembershipEdit } from '../shared/project-membership';
import { API, ApiFailure, request } from './api';

export type WorkflowTarget = { operation: string; name?: string; reference?: string; kind?: 'branch' | 'tag'; baseSha?: string; headSha?: string; blobSha?: string; baseBranch?: string; headBranch?: string; headRepoId?: number; baseRepoId?: number; owner?: string; archived?: boolean; expectedArchived?: boolean; projectId?: number; fieldId?: string; viewId?: string; number?: number; cardId?: number; cardKind?: 'issue'|'pull'; revision?: number; visibility?: 'personal' | 'shared'; assetId?: number; assetSize?: number; reviewerId?: number; reviewerKind?: 'user' | 'team'; draftPullId?: number; reviewThreadId?: number; reviewCommentId?: number; reviewSuggestionId?: number; reviewIntentId?: number; reviewCount?: number; discussionNativeId?: number; discussionIdentity?: string; batchIssues?: number[]; graphEdits?: Array<{ targetId: number; repoId: number; action: 'add' | 'remove'; type?: 'parent' | 'duplicate' | 'related'; willChange: boolean }>; membershipEdit?: MembershipEdit; bulkFieldCards?: Array<{ id: number; number: number; kind: 'issue' | 'pull' }> };
type Pending = { target: WorkflowTarget; time: number };
const disabled = (error: ApiFailure) => ['REF_WRITE_DISABLED', 'FORK_WRITE_DISABLED', 'FORK_SYNC_WRITE_DISABLED', 'FORK_CONFLICT_RESOLUTION_DISABLED', 'FORK_SYNC_GIT_UNAVAILABLE', 'RELEASES_DISABLED', 'REPOSITORY_ARCHIVE_DISABLED', 'ISSUE_METADATA_DISABLED', 'RELEASE_PUBLISH_DISABLED', 'RELEASE_MANAGE_DISABLED', 'RELEASE_ASSET_UPLOAD_DISABLED', 'RELEASE_ASSET_RENAME_DISABLED', 'RELEASE_ASSET_DELETE_DISABLED', 'NOTIFICATION_WRITE_DISABLED', 'ORGANIZATION_WRITE_DISABLED', 'FORK_MERGE_DISABLED', 'PROJECT_CUSTOM_FIELDS_DISABLED', 'PROJECTS_SAVED_VIEWS_DISABLED', 'PROJECTS_VIEW_DISABLED', 'PROJECTS_READ_DISABLED', 'PROJECTS_WRITE_DISABLED', 'PROJECT_COLUMNS_DISABLED', 'PROJECT_COLUMN_ORDER_DISABLED', 'PROJECT_COLUMN_DEFAULT_DISABLED', 'PROJECT_COLUMN_PERMUTATION_DISABLED', 'PROJECT_CARD_PLACEMENT_DISABLED', 'PROJECT_CARD_DETACHMENT_DISABLED', 'PROJECT_MULTI_SELECT_DISABLED', 'PROJECT_ITERATIONS_DISABLED', 'PROJECT_RECURRING_DISABLED', 'PROJECT_FORMULAS_DISABLED', 'PROJECT_MEMBERSHIP_DISABLED', 'PROJECT_DEFAULTS_DISABLED', 'PROJECT_REQUIRED_DISABLED', 'PROJECT_BULK_FIELDS_DISABLED', 'WIKI_DISABLED', 'ACCOUNT_DISABLED', 'ISSUE_TEMPLATE_MANAGEMENT_DISABLED', 'TEMPLATE_GIT_UNAVAILABLE', 'REVIEWER_REQUESTS_DISABLED', 'REVIEWER_MANAGEMENT_DISABLED', 'NATIVE_PR_DRAFTS_DISABLED', 'NATIVE_REVIEWS_DISABLED', 'NATIVE_ISSUE_TEXT_DISABLED', 'DISCUSSION_CONTENT_DISABLED', 'FORK_CONTENT_DISABLED', 'ISSUE_GOVERNANCE_DISABLED', 'ISSUE_RELATIONS_DISABLED', 'ISSUE_DEPENDENCIES_DISABLED', 'ISSUE_BATCH_DISABLED', 'ISSUE_BATCH_PLAN_DISABLED', 'ISSUE_ADVANCED_LABELS_DISABLED', 'MILESTONE_LIFECYCLE_DISABLED', 'MAINTENANCE_MODE'].includes(error.code || '');
export function useWorkflowLeaveGuard(dirty: boolean, busy: boolean) {
  const current = useRef({ dirty, busy }); current.current = { dirty, busy };
  useEffect(() => { const unload = (event: BeforeUnloadEvent) => { if (current.current.dirty || current.current.busy) { event.preventDefault(); event.returnValue = ''; } }; const leave = (event: MouseEvent) => { const link = (event.target as HTMLElement).closest?.('a[href]'); if (link && link.getAttribute('target') !== '_blank' && (current.current.dirty || current.current.busy) && !window.confirm(current.current.busy ? '当前操作仍在进行，离开后需要核对创建结果。确认离开？' : '离开后，本页未提交的表单会丢失。确认离开？')) { event.preventDefault(); event.stopPropagation(); } }; window.addEventListener('beforeunload', unload); document.addEventListener('click', leave, true); return () => { window.removeEventListener('beforeunload', unload); document.removeEventListener('click', leave, true); }; }, []);
}
export function useWorkflowWrite(me: MeResponse, repoId: number, scope: string, noun = '创建') {
  const key = `luojia:pending-workflow:${me.user!.id}:${repoId}:${scope}`, lock = useRef(false), mounted = useRef(true);
  const [pending, setPending] = useState<Pending | null>(() => { try { const text = sessionStorage.getItem(key); if (!text) return null; const value = JSON.parse(text); return value && typeof value.target?.operation === 'string' ? value : { target: { operation: 'unknown' }, time: 0 }; } catch { return { target: { operation: 'unknown' }, time: 0 }; } });
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [failure, setFailure] = useState<unknown>();
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  async function run<T>(path: string, body: unknown, target: WorkflowTarget, validate: (value: T) => boolean, method: 'POST' | 'PATCH' | 'DELETE' = 'POST'): Promise<T | null> {
    if (lock.current || pending || !mounted.current) return null;
    lock.current = true; setBusy(true); setError(''); setFailure(undefined); let sent = false;
    try {
      const marker = { target, time: Date.now() }; sessionStorage.setItem(key, JSON.stringify(marker)); setPending(marker); sent = true;
      const value = await request<T>(API + path, undefined, { method, headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': me.csrfToken }, body: JSON.stringify(body) });
      if (!validate(value)) throw Error(`服务未返回完整、匹配的${noun}结果。`);
      if (mounted.current) { sessionStorage.removeItem(key); setPending(null); }
      // A page that left before receiving its result must reconcile this exact target later.
      return value;
    } catch (failure) {
      if (mounted.current) setFailure(failure);
      const unknown = sent && (!(failure instanceof ApiFailure) || /UNKNOWN|UNCERTAIN|UNCONFIRMED/.test(failure.code || '')
        || failure.status >= 500 && !disabled(failure));
      if (!unknown) { try { sessionStorage.removeItem(key); if (mounted.current) setPending(null); } catch {} }
      const uncertain = noun === '创建' ? '创建结果待核对，可能已经执行；请核对原目标，不要重新提交或更名重发。' : `${noun}结果待核对，可能已经执行。请先核对原目标。`;
      if (mounted.current) setError(!sent ? `浏览器无法保存核对标记，${noun}请求未发出。` : (unknown ? uncertain : '') + (failure instanceof Error ? failure.message : '操作未完成。'));
      return null;
    } finally { lock.current = false; if (mounted.current) setBusy(false); }
  }
  function acknowledge() { if (lock.current) return; try { sessionStorage.removeItem(key); setPending(null); setError(''); } catch { setError('无法保存核对结果，请保留当前状态。'); } }
  function clearError() { setError(''); setFailure(undefined); }
  return { run, busy, error, failure, pending, acknowledge, clearError };
}
export function WorkflowRecovery({ write, read, after, noun = '创建' }: { write: ReturnType<typeof useWorkflowWrite>; read: (target: WorkflowTarget) => Promise<string>; after?: () => void; noun?: string }) {
  const [reading, setReading] = useState(false), [message, setMessage] = useState(''), [verified, setVerified] = useState(false), [confirm, setConfirm] = useState(false);
  useEffect(() => { setMessage(''); setVerified(false); setConfirm(false); }, [write.pending?.time]);
  if (!write.pending || write.busy) return null;
  return <section className="workflow-recovery" role="alert"><h3>上次{noun}结果待核对</h3><p>原目标：{write.pending.target.name || write.pending.target.operation}。此处只读取，不重发请求。</p><button type="button" className="button secondary" disabled={reading} onClick={async () => { setReading(true); setVerified(false); setConfirm(false); try { setMessage(await read(write.pending!.target)); setVerified(true); } catch (error) { setMessage(error instanceof Error ? error.message : '仍无法核对'); } finally { setReading(false); } }}>核对原目标</button>{message && <p className="workflow-read-result">{message}</p>}{verified && <><label className="workflow-confirm"><input type="checkbox" checked={confirm} onChange={event => setConfirm(event.target.checked)} />我已核对原目标，之后的{noun}由我重新选择并确认</label><button type="button" className="button secondary" disabled={!confirm || reading} onClick={() => { write.acknowledge(); after?.(); }}>结束{noun}核对</button></>}</section>;
}

