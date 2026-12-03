import { useCallback, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { RefreshCw, Star } from 'lucide-react';
import type { MeResponse, Repository } from '../shared/contracts';
import type { RepositoryStar as RepositoryStarState } from '../shared/social';
import { API, ApiFailure, request } from './api';
import './repository-star.css';

export default function RepositoryStar({ me, repo }: { me: MeResponse; repo: Repository }) {
  const client = useQueryClient();
  const socialRead = (me.mode === 'demo' && !!me.localDemoStar) || (me.mode === 'gitea' && me.collaborationFeatures?.socialRead !== false);
  const socialWrite = (me.mode === 'demo' && !!me.localDemoStar) || (me.mode === 'gitea' && me.collaborationFeatures?.socialWrite === true);
  const mounted = useRef(false);
  const busyRef = useRef(false);
  const controller = useRef<AbortController | null>(null);
  const [snapshot, setSnapshot] = useState<RepositoryStarState | null>(null);
  const [reading, setReading] = useState(socialRead);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [uncertain, setUncertain] = useState(false);

  const load = useCallback(async (preserveNotice = false) => {
    if (!socialRead) return;
    controller.current?.abort();
    const abort = new AbortController();
    controller.current = abort;
    setReading(true);
    setError('');
    if (!preserveNotice) setNotice('');
    try {
      const next = await request<RepositoryStarState>(`${API}/repos/${repo.id}/star`, abort.signal, { cache: 'no-store' });
      if (mounted.current && !abort.signal.aborted) {
        setSnapshot(next);
        setUncertain(false);
      }
    } catch (failure) {
      if (mounted.current && !abort.signal.aborted) {
        if (failure instanceof ApiFailure && failure.code === 'SOCIAL_DISABLED') {
          setSnapshot(null);
          setError('');
        } else {
          setError(failure instanceof Error ? failure.message : '无法读取收藏状态。');
        }
      }
    } finally {
      if (mounted.current && !abort.signal.aborted) setReading(false);
    }
  }, [repo.id, socialRead]);

  useEffect(() => {
    mounted.current = true;
    void load();
    return () => {
      mounted.current = false;
      controller.current?.abort();
    };
  }, [load]);

  const invalidateDiscovery = useCallback(async () => {
    await Promise.all([
      client.invalidateQueries({ queryKey: ['repo'] }),
      client.invalidateQueries({ queryKey: ['repos'] }),
      client.invalidateQueries({ queryKey: ['workspace'] }),
      client.invalidateQueries({ queryKey: ['star-ranking'] }),
      client.invalidateQueries({ queryKey: ['home-highlights', me.user?.id] }),
    ]);
  }, [client, me.user?.id]);

  async function toggle() {
    if (!socialWrite || !snapshot || busyRef.current || reading) return;
    busyRef.current = true;
    setBusy(true);
    setError('');
    setNotice('');
    setUncertain(false);
    const desired = !snapshot.starred;
    try {
      const next = await request<RepositoryStarState>(`${API}/repos/${repo.id}/star`, undefined, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': me.csrfToken },
        body: JSON.stringify({
          expectedRevision: snapshot.revision,
          confirm: true,
          nonAtomic: true,
          starred: desired,
        }),
      });
      if (mounted.current) {
        setSnapshot(next);
        await invalidateDiscovery();
      }
    } catch (failure) {
      if (!mounted.current) return;
      if (failure instanceof ApiFailure && (failure.status === 409 || failure.code === 'SOCIAL_CHANGED' || failure.code === 'SOCIAL_NO_CHANGE')) {
        setNotice('收藏状态已变化，已同步最新状态。');
        await load(true);
        await client.invalidateQueries({ queryKey: ['repo'] });
      } else {
        setUncertain(true);
        setError(failure instanceof Error ? failure.message : '收藏操作结果待核对，请刷新状态后再试。');
      }
    } finally {
      busyRef.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  if (!socialRead) {
    return (
      <div className="repository-star">
        <button
          type="button"
          className="repository-star-button"
          disabled
          title={me.mode === 'demo' ? '示例环境不模拟真实 Star 写入' : '当前环境未开放收藏功能'}
          aria-label={`收藏数 · ${repo.stars}`}
        >
          <Star size={14} aria-hidden="true" />
          <span>Star · {repo.stars}</span>
        </button>
      </div>
    );
  }

  const starred = snapshot?.starred ?? false;
  const label = busy ? (starred ? '取消中…' : '收藏中…') : reading && !snapshot ? '读取中…' : starred ? '已收藏' : '收藏';

  return (
    <div className="repository-star">
      <button
        type="button"
        className={`repository-star-button${starred ? ' starred' : ''}`}
        aria-pressed={snapshot ? starred : undefined}
        aria-label={`${starred ? '取消收藏' : '收藏'}项目（当前 ${repo.stars} 个 Star）`}
        disabled={!socialWrite || !snapshot || busy || reading}
        title={!socialWrite ? '当前环境仅开放只读收藏状态' : starred ? '点击取消收藏' : '点击收藏此项目'}
        onClick={() => void toggle()}
      >
        <Star size={14} aria-hidden="true" />
        <span>{label}</span>
        <span className="repository-star-count" aria-hidden="true">· {repo.stars}</span>
      </button>
      {(error || notice) && (
        <span className="repository-star-feedback" role={error ? 'alert' : 'status'}>
          <span>{error || notice}</span>
          {uncertain && (
            <button type="button" className="text-link" onClick={() => { void load(); void client.invalidateQueries({ queryKey: ['repo'] }); }}>
              <RefreshCw size={12} aria-hidden="true" />刷新状态
            </button>
          )}
        </span>
      )}
    </div>
  );
}
