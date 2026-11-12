import { useRef, useState } from 'react';
import { useIsFetching, useQueryClient, type Query } from '@tanstack/react-query';
import type { Comment, Discussion, MeResponse, PageResult } from '../shared/contracts';
import { API, ApiFailure, request } from './api';

type Phase = 'idle' | 'comment' | 'state' | 'refresh' | 'refresh-needed' | 'unknown';
type Ack = { kind: 'comment' | 'state'; value: Comment | Discussion; committed: () => void };

// One discussion owns one write gate, including the reads that reconcile a write.
export function useDiscussionWrite(me: MeResponse, path: string, page: number) {
  const client = useQueryClient(), lock = useRef(false), phaseRef = useRef<Phase>('idle'), ack = useRef<Ack | null>(null);
  const [phase, setPhase] = useState<Phase>('idle'), [error, setError] = useState(''), [notice, setNotice] = useState(''), [checked, setChecked] = useState(false);
  const commentsPath = `${path}/comments?page=${page}`;
  const predicate = (query: Query) => query.queryKey[0] === 'collaboration' && query.queryKey[1] === me.user!.id && (query.queryKey[2] === path || query.queryKey[2] === commentsPath);
  const fetching = useIsFetching({ predicate });
  const readFailed = client.getQueryState(['collaboration', me.user!.id, path])?.status === 'error' || client.getQueryState(['collaboration', me.user!.id, commentsPath])?.status === 'error';
  const move = (next: Phase) => { phaseRef.current = next; setPhase(next); };
  const busy = phase === 'comment' || phase === 'state' || phase === 'refresh';

  async function sync() {
    // Other views become stale, but unrelated reads must not delay this task.
    await client.invalidateQueries({ queryKey: ['collaboration', me.user!.id], refetchType: 'none' });
    for (const key of ['workspace', 'repos', 'repo']) void client.invalidateQueries({ queryKey: [key], refetchType: 'none' });
    await client.refetchQueries({ predicate }, { throwOnError: true });
    const detail = client.getQueryData<Discussion>(['collaboration', me.user!.id, path]);
    const comments = client.getQueryData<PageResult<Comment>>(['collaboration', me.user!.id, commentsPath]);
    if (!detail || !comments) throw Error('讨论信息尚未读取完整。');
    if (ack.current?.kind === 'state' && detail.state !== (ack.current.value as Discussion).state) throw Error('当前状态与操作回执不同，请核对最新记录。');
    if (ack.current?.kind === 'comment' && page === 1 && !comments.hasMore && !comments.items.some(item => item.id === (ack.current!.value as Comment).id)) throw Error('评论已有提交回执，但列表尚未同步。');
  }

  async function run(kind: 'comment' | 'state', payload: { body: string } | { state: string }, committed: (value: Comment | Discussion) => void) {
    if (lock.current || phaseRef.current !== 'idle' || readFailed || client.isFetching({ predicate })) return;
    lock.current = true; ack.current = null; setError(''); setNotice(''); setChecked(false); move(kind);
    try {
      const value = await request<Comment | Discussion>(`${API}${path}${kind === 'comment' ? '/comments' : ''}`, undefined, {
        method: kind === 'comment' ? 'POST' : 'PATCH', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': me.csrfToken }, body: JSON.stringify(payload),
      });
      const valid = value && (kind === 'comment' ? Number.isSafeInteger((value as Comment).id) && (value as Comment).id > 0 : (value as Discussion).number === Number(path.split('/').at(-1)) && (value as Discussion).state === (payload as { state: string }).state);
      if (!valid) throw Error('返回回执无法确认，请核对原讨论记录。');
      ack.current = { kind, value, committed: () => committed(value) }; move('refresh');
      try { await sync(); } catch (failure) {
        setError(`操作已有提交回执，刷新未完成：${failure instanceof Error ? failure.message : '请重新读取。'}`); move('refresh-needed'); return;
      }
      ack.current.committed(); ack.current = null; move('idle');
      setNotice(kind === 'comment' ? '评论已发布，讨论记录已更新。' : '');
    } catch (failure) {
      const knownRejection = failure instanceof ApiFailure && ([400, 401, 403, 404, 422, 429].includes(failure.status) || failure.code === 'STATE_CHANGED');
      setError(failure instanceof Error ? failure.message : '暂时无法完成操作。');
      move(knownRejection ? failure instanceof ApiFailure && failure.status === 409 ? 'refresh-needed' : 'idle' : 'unknown');
    } finally { lock.current = false; }
  }

  async function recheck() {
    if (lock.current || phase === 'unknown' && !checked) return;
    const previous = phase; lock.current = true; move('refresh');
    try {
      await sync(); ack.current?.committed(); ack.current = null; setError(''); move('idle');
      setNotice('已重新读取最新讨论。未自动重发任何操作；请核对记录后决定下一步。');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : '讨论读取失败。'); move(previous === 'unknown' ? 'unknown' : 'refresh-needed');
    } finally { lock.current = false; }
  }
  return { run, recheck, phase, busy, readFailed, locked: phase !== 'idle' || fetching > 0 || readFailed, error, notice, checked, setChecked,
    status: phase === 'comment' ? '正在发布评论…' : phase === 'state' ? '正在更新讨论状态…' : phase === 'refresh' ? '正在同步讨论和评论，请稍候…' : '' };
}
export type DiscussionWrite = ReturnType<typeof useDiscussionWrite>;
