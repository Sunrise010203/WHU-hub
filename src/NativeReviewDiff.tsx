import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { MessageSquarePlus } from 'lucide-react';
import type { MeResponse, PullRequest, Repository } from '../shared/contracts';
import type { NativeReviewContext, ReviewSuggestionIntent, ReviewThreadRoot, ThreadedReviewInput } from '../shared/native-review-threads';
import { post, API } from './api';
import { CompactSelect } from './CompactSelect';
import { useWorkflowLeaveGuard, useWorkflowWrite, WorkflowRecovery } from './workflow-write';
import { indexReviewDiff, reviewAnchor } from './review-diff';
import type { DiffLineAnchor, ReviewAnchor } from './review-diff';
import { checkReviewContext, checkReviewPreview, checkedThread, readReview, reviewPage, reviewQuery, reviewText,
  sameAnchor, threadOnCurrentDiff, unavailableReview } from './native-review-client';
import { actionInput, actionMarker, actionTitle, intentStatus, reconcileReview, validateActionReceipt, type ReviewAction } from './native-review-actions';
import NativeReviewThread from './NativeReviewThread';
import './native-review.css';

const fail = (error: unknown) => error instanceof Error ? error.message : '暂时无法完成审核操作。';
const lineStyle = (line: string) => line.startsWith('+') ? 'added' : line.startsWith('-') ? 'removed' : line.startsWith('@@') ? 'hunk' : '';
const versionLabel = (a: ReviewAnchor) => a.path + ' · ' + (a.side === 'old' ? '旧版 ' : '新版 ') + a.start_line + (a.end_line !== a.start_line ? '–' + a.end_line : '') + ' 行';

type Props = { me: MeResponse; repo: Repository; pr: PullRequest; text: string; label: string; collapsed?: boolean; showEmpty?: boolean };
type Selection = { start: DiffLineAnchor; end: DiffLineAnchor; body: string };
type ReviewPlan = { action: ReviewAction; revision: string };
const choices = [
  { value: 'COMMENT', label: '评论' }, { value: 'APPROVED', label: '批准' }, { value: 'REQUEST_CHANGES', label: '请求修改' },
] as const;

function RawDiff({ text, label, showEmpty }: Pick<Props, 'text' | 'label' | 'showEmpty'>) {
  return text ? <pre id="pr-diff" className="collab-diff" tabIndex={0} aria-label={label}>{text.split('\n').map((line, index) =>
    <span key={index} className={lineStyle(line)}>{line}{'\n'}</span>)}</pre> : showEmpty ? <p>无可显示的文本差异。</p> : null;
}

export default function NativeReviewDiff(props: Props) {
  const { me, repo, pr, text, label, showEmpty } = props;
  const root = '/repos/' + repo.id + '/pulls/' + pr.number + '/review-threads';
  const enabled = me.collaborationFeatures?.nativeReviewThreads !== false;
  const write = useWorkflowWrite(me, repo.id, 'native-review-' + pr.number, '行级审核');
  const context = useQuery({
    queryKey: ['native-review', me.user?.id, root, 'context', pr.headSha, pr.baseSha, pr.state, pr.merged],
    queryFn: async ({ signal }) => checkReviewContext(await readReview(root + '/context', signal), pr),
    enabled: enabled && me.mode === 'gitea' && pr.baseRepoId === repo.id,
    retry: false, gcTime: 0, refetchOnWindowFocus: false,
  });
  if (enabled && context.isSuccess) return <ReviewWorkspace {...props} root={root} context={context.data} write={write} />;
  return <>
    <RawDiff text={text} label={label} showEmpty={showEmpty} />
    {write.pending && <p className="collab-notice" role="alert">有行级审核结果待核对。恢复原审核接口后可继续核对。</p>}
    {enabled && context.error && (!unavailableReview(context.error) || write.pending) && <p className="inline-error" role="alert">
      {fail(context.error)} <button type="button" className="text-link" disabled={context.isFetching} onClick={() => void context.refetch()}>重新读取行级审核</button>
    </p>}
  </>;
}

function ReviewWorkspace({ me, repo, pr, text, label, collapsed, showEmpty, root, context, write }: Props & {
  root: string; context: NativeReviewContext; write: ReturnType<typeof useWorkflowWrite>;
}) {
  const client = useQueryClient();
  const diff = useMemo(() => indexReviewDiff(text), [text]);
  const [line, setLine] = useState<Selection>(), [queued, setQueued] = useState<ReviewThreadRoot[]>([]);
  const [event, setEvent] = useState<ThreadedReviewInput['event']>('COMMENT'), [body, setBody] = useState('');
  const [plan, setPlan] = useState<ReviewPlan>(), [confirm, setConfirm] = useState(false);
  const [note, setNote] = useState(''), [failure, setFailure] = useState(''), [preparing, setPreparing] = useState(false);
  const [freshHead, setFreshHead] = useState(false), [cursor, setCursor] = useState(0), [epoch, setEpoch] = useState(0);
  const [expanded, setExpanded] = useState(!collapsed), [openThread, setOpenThread] = useState<number>();
  const [completedThread, setCompletedThread] = useState<number>();
  const ref = useRef<HTMLDivElement>(null), editor = useRef<HTMLTextAreaElement>(null), previewRef = useRef<HTMLDivElement>(null);
  const active = useRef(true), preparingLock = useRef(false), writeLock = useRef(false);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  const busy = preparing || write.busy;
  const locked = busy || !!write.pending || !!plan || freshHead;
  const canDiscuss = pr.state === 'open' && !pr.merged && !repo.archived && repo.pullsEnabled !== false;
  const writable = canDiscuss && !freshHead;
  const canVote = pr.author.id !== me.user!.id;
  useWorkflowLeaveGuard(!!line?.body || !!queued.length || !!body, busy);

  const source = useQuery({
    queryKey: ['native-review', me.user?.id, 'source-access', pr.headRepoId],
    queryFn: ({ signal }) => readReview<Repository>('/repos/' + pr.headRepoId, signal),
    enabled: expanded && canDiscuss && pr.headRepoId !== repo.id, retry: false, gcTime: 0, refetchOnWindowFocus: false,
  });
  const sourceRepo = pr.headRepoId === repo.id ? repo : source.error ? undefined : source.data;
  const canApply = writable && sourceRepo?.id === pr.headRepoId && sourceRepo.permissions?.write === true && !sourceRepo.archived;
  const threads = useQuery({
    queryKey: ['native-review', me.user?.id, root, 'threads', cursor, epoch, context.commit_id, context.base_commit_id],
    queryFn: async ({ signal }) => reviewPage(await readReview(root + reviewQuery(cursor), signal), cursor, 'threads', v => checkedThread(v, context)),
    enabled: expanded || !!write.pending, retry: false, gcTime: 0, refetchOnWindowFocus: false,
  });

  const anchor = line && reviewAnchor(line.start, line.end);
  const endOptions = line ? [...diff.anchors.values()].flat().filter(at => at.hunk === line.start.hunk && at.path === line.start.path &&
    at.side === line.start.side && at.line >= line.start.line) : [];
  function select(at: DiffLineAnchor) {
    if (locked || !writable) return;
    setLine({ start: at, end: at, body: line?.body ?? '' });
    requestAnimationFrame(() => editor.current?.focus());
  }
  function locate(a: ReviewAnchor) {
    const nodes = ref.current?.querySelectorAll<HTMLButtonElement>('button[data-review-line]');
    const node = nodes && [...nodes].find(e => e.dataset.side === a.side && e.dataset.path === a.path &&
      Number(e.dataset.reviewLine) === a.start_line);
    if (!node) { setNote('当前差异中找不到此行，原位置仍显示在线程标题中。'); return; }
    node.focus({ preventScroll: true });
    node.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  function enqueue() {
    if (!writable || locked || !line || !anchor || !line.body.trim() || !reviewText(line.body) || queued.length >= 100) return;
    setQueued([...queued, { ...anchor, body: line.body }]);
    setLine(undefined);
  }
  function refresh() {
    setCursor(0); setEpoch(value => value + 1);
  }
  function freshDiff() {
    void client.invalidateQueries({ queryKey: ['collaboration', me.user!.id] });
    void client.invalidateQueries({ queryKey: ['fork-diff', me.user!.id, repo.id, pr.number] });
  }

  async function stage(action: ReviewAction) {
    if (action.kind !== 'recover' && !writable || locked || preparingLock.current || writeLock.current) return;
    preparingLock.current = true;
    setPreparing(true); setFailure(''); setNote(''); setConfirm(false); write.clearError();
    const { path, input } = actionInput(root, action);
    try {
      const checked = checkReviewPreview(await post(API + path + '/preview', me.csrfToken, input));
      if (!active.current) return;
      setPlan({ action, revision: checked.revision });
      requestAnimationFrame(() => previewRef.current?.focus());
    } catch (e) { if (active.current) setFailure(fail(e)); }
    finally { preparingLock.current = false; if (active.current) setPreparing(false); }
  }
  async function submit() {
    if (!plan || !confirm || plan.action.kind !== 'recover' && !writable || write.pending || writeLock.current) return;
    writeLock.current = true;
    const { action, revision } = plan, { path, input } = actionInput(root, action);
    setPreparing(true); setFailure('');
    try {
      const marker = await actionMarker(action, context);
      const result = await write.run(path, { input, expectedPreview: revision, confirm: true, nonAtomic: true }, marker,
        value => validateActionReceipt(value, action, context, me));
      if (!active.current) return;
      setPlan(undefined); setConfirm(false);
      if (!result) return;
      setNote(actionTitle(action) + '已完成。');
      if (action.kind === 'create') {
        setQueued([]); setBody(''); setEvent('COMMENT');
        setOpenThread((result as { threads: { id: number }[] }).threads[0].id);
        void client.invalidateQueries({ queryKey: ['collaboration', me.user!.id, '/repos/' + repo.id + '/pulls/' + pr.number + '/reviews?page=1'] });
        void client.invalidateQueries({ queryKey: ['fork-reviews', me.user!.id, repo.id, pr.number] });
      } else setCompletedThread(action.thread.id);
      if (action.kind === 'apply' || action.kind === 'recover') {
        const intent = result as ReviewSuggestionIntent;
        setNote('建议 #' + intent.suggestion_id + ' · ' + intentStatus(intent) + ' · 结果提交 ' + intent.new_head.slice(0, 12) + '。');
        if (intent.state === 'APPLIED') setFreshHead(true);
      }
      refresh();
    } catch (e) { if (active.current) setFailure(fail(e)); }
    finally { writeLock.current = false; if (active.current) setPreparing(false); }
  }
  function create() {
    if (!writable || locked || !queued.length || !reviewText(body) || !canVote && event !== 'COMMENT') return;
    void stage({ kind: 'create', input: { selection: context.selection, event, body, threads: queued, commit_id: context.commit_id, base_commit_id: context.base_commit_id } });
  }
  const action = plan?.action;
  const verdict = action?.kind === 'create' ? choices.find(choice => choice.value === action.input.event)?.label : undefined;
  const replacement = action?.kind === 'apply' ? action.suggestion.replacement : action?.kind === 'suggest' ? action.replacement : undefined;

  return <div className="native-review-workspace" ref={ref}>
    {text ? <div id="pr-diff" className="native-review-diff collab-diff" role="region" tabIndex={0} aria-label={label}>
      {diff.rows.map((content, index) => {
        const coords = diff.anchors.get(index);
        return <div key={index} className={'native-diff-row ' + lineStyle(content)}>
          {(['old', 'new'] as const).map(side => {
            const coord = coords?.find(c => c.side === side);
            return coord ? <button key={side} type="button" className="native-diff-line" data-review-line={coord.line} data-side={side} data-path={coord.path}
              aria-label={'评论 ' + coord.path + ' ' + (side === 'old' ? '旧版' : '新版') + '第 ' + coord.line + ' 行'}
              aria-pressed={!!anchor && sameAnchor(anchor, reviewAnchor(coord, coord)!)} aria-disabled={locked || !writable}
              onClick={() => select(coord)}>{coord.line}</button> : <span key={side} className="native-diff-gutter" aria-hidden="true" />;
          })}
          <code>{content || ' '}</code>
        </div>;
      })}
    </div> : showEmpty && <p>无可显示的文本差异。</p>}
    {writable && diff.anchors.size > 0 && <p className="muted native-review-hint"><MessageSquarePlus size={14} aria-hidden="true" />选择旧版或新版行号添加评论。</p>}
    {line && anchor && <div className="native-review-editor" aria-label="添加行评论">
      <p><strong>{versionLabel(anchor)}</strong></p>
      {endOptions.length > 1 && <label>结束行号<CompactSelect label="结束行号" value={String(line.end.line)}
        options={endOptions.map(coord => ({ value: String(coord.line), label: String(coord.line) }))}
        disabled={locked} onChange={value => {
          const choice = endOptions.find(coord => String(coord.line) === value);
          if (choice) setLine({ ...line, end: choice });
        }} /></label>}
      <label>行评论<textarea ref={editor} rows={4} maxLength={65536} disabled={locked} value={line.body} onChange={e => setLine({ ...line, body: e.target.value })} /></label>
      <div className="collab-actions">
        <button className="button secondary" type="button" disabled={locked || !line.body.trim() || !reviewText(line.body) || queued.length >= 100} onClick={enqueue}>加入本次审核</button>
        <button className="text-link" type="button" disabled={locked} onClick={() => setLine(undefined)}>取消行评论</button>
      </div>
    </div>}
    {!!queued.length && <section className="native-review-editor" aria-label="本次待发布的审核">
      <h4>待发布行评论 · {queued.length}</h4>
      <ol>{queued.map((entry, index) => <li key={index}><bdi>{versionLabel(entry)}</bdi>
        <p className="native-review-message">{entry.body}</p>
        <button className="text-link" type="button" disabled={locked} onClick={() => setQueued(queued.filter((_, i) => i !== index))}>移除第 {index + 1} 条评论</button>
      </li>)}</ol>
      {canVote && <label>本次审核结论<CompactSelect label="本次审核结论" value={event} options={[...choices]} disabled={locked}
        onChange={value => setEvent(value as ThreadedReviewInput['event'])} /></label>}
      <label>审核说明（可选）<textarea value={body} rows={3} maxLength={65536} disabled={locked} onChange={e => setBody(e.target.value)} /></label>
      <button className="button secondary" type="button" disabled={locked || !reviewText(body)} onClick={create}>核对本次行级审核</button>
    </section>}
    {action && <div className="native-review-editor native-review-confirm" tabIndex={-1} ref={previewRef}>
      <h4>{actionTitle(action)}</h4>
      {action.kind === 'create' ? <>
        <p>{verdict} · 来源提交 <code>{context.commit_id.slice(0, 12)}</code> · 目标提交 <code>{context.base_commit_id.slice(0, 12)}</code></p>
        <ul>{action.input.threads.map((a, index) => <li key={index}>{versionLabel(a)}</li>)}</ul>
      </> : <p>{versionLabel(action.thread)} · 线程 #{action.thread.id}</p>}
      {action.kind === 'apply' && <p>确认后，代码服务会在 <code>{pr.head}</code> 尝试发布新提交。</p>}
      {replacement !== undefined && (replacement ? <pre><code>{replacement}</code></pre> : <p>删除所选行</p>)}
      {action.kind === 'recover' && <p>将对照分支核对原发布回执 #{action.intent.id}，不会发布新提交。</p>}
      {action.kind === 'mutate' && action.input.action === 'DELETE' && <p>将删除评论 #{action.input.comment_id} 的正文。</p>}
      {action.kind === 'mutate' && action.input.body && <p className="native-review-message">{action.input.body}</p>}
      <label className="workflow-confirm"><input type="checkbox" checked={confirm} disabled={busy} onChange={e => setConfirm(e.target.checked)} />我已核对版本和操作</label>
      <div className="collab-actions">
        <button type="button" className="button primary" disabled={!confirm || busy || !!write.pending} onClick={() => void submit()}>确认{actionTitle(action)}</button>
        <button type="button" className="button secondary" disabled={busy} onClick={() => { setPlan(undefined); setConfirm(false); }}>取消核对</button>
      </div>
    </div>}
    {note && <p className="collab-notice" role="status">{note} {freshHead && <button type="button" className="text-link" onClick={freshDiff}>读取更新后的 PR</button>}</p>}
    {(failure || write.error) && <p className="inline-error" role="alert">{failure || write.error}</p>}
    <WorkflowRecovery write={write} noun="行级审核" read={target => reconcileReview(root, context, target, me)}
      after={() => { setQueued([]); setLine(undefined); setBody(''); refresh(); freshDiff(); }} />
    <details className="native-review-threads" open={expanded} onToggle={e => setExpanded(e.currentTarget.open)}>
      <summary>行级审核线程</summary>
      {expanded && <div className="native-review-list">
        {threads.isPending && <p role="status">正在读取审核线程…</p>}
        {threads.error && <p role="alert" className="inline-error">{fail(threads.error)} <button type="button" className="text-link" onClick={refresh}>重新读取第一页</button></p>}
        {threads.isSuccess && !threads.data.rows.length && <p className="muted">暂无行级审核线程。</p>}
        {threads.isSuccess && threads.data.rows.map(t => <article key={t.id} className="native-thread">
          <div className="native-thread-title">
            <button type="button" className="text-link" aria-expanded={openThread === t.id} onClick={() => setOpenThread(openThread === t.id ? undefined : t.id)}>
              #{t.id} · {versionLabel(t)}
            </button>
            <span>{t.resolve_doer_id ? '已解决' : '待处理'}{!threadOnCurrentDiff(t, context) ? ' · 历史位置' : ''}</span>
            {threadOnCurrentDiff(t, context) && text && <button type="button" className="text-link" onClick={() => locate(t)}>定位差异</button>}
          </div>
          {openThread === t.id && <NativeReviewThread root={root} context={context} me={me} item={t} controls={writable} canApply={canApply}
            locked={locked} changed={epoch} completed={completedThread === t.id ? epoch : 0} stage={action => void stage(action)} />}
        </article>)}
        {threads.isSuccess && (cursor > 0 || threads.data.next !== null) && <div className="collab-actions">
          {cursor > 0 && <button type="button" className="text-link" onClick={refresh}>返回第一批线程</button>}
          {threads.data.next !== null && <button type="button" className="text-link" onClick={() => setCursor(threads.data.next!)}>下一批线程</button>}
        </div>}
      </div>}
    </details>
  </div>;
}
