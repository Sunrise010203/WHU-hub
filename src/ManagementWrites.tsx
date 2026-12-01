import { useEffect, useRef, useState } from 'react';
import type { MeResponse } from '../shared/contracts';
import type { WriteCapabilities } from '../shared/management';
import { usePrivateRead } from './admin-reads';
import { useWorkflowWrite, WorkflowRecovery, type WorkflowTarget } from './workflow-write';
import './management.css';

export function useWriteCapabilities(me: MeResponse) {
  return usePrivateRead<WriteCapabilities>(me, '/write-capabilities', value => { if (!value || ['releasePublish', 'notificationRead', 'organizationWrite', 'forkMerge'].some(k => typeof value[k as keyof WriteCapabilities] !== 'boolean')) throw Error('无法核验写入能力。'); return value; }, me.mode === 'gitea');
}
export function ConfirmedAction({ me, repoId = 0, scope, path, input, label, description, name, ready = true, validate, read, after }: {
  me: MeResponse; repoId?: number; scope: string; path: string; input: Record<string, unknown>; label: string; description: string; name?: string; ready?: boolean;
  validate(value: any): boolean; read(target: WorkflowTarget): Promise<string>; after?(value: any): void;
}) {
  const write = useWorkflowWrite(me, repoId, scope), [confirmed, setConfirmed] = useState(false), [done, setDone] = useState(false), version = JSON.stringify(input);
  const mounted = useRef(true), current = useRef(''); current.current = `${me.user!.id}:${repoId}:${scope}:${path}:${version}`;
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => { setConfirmed(false); setDone(false); }, [version, path]);
  useEffect(() => { if (!ready) setConfirmed(false); }, [ready]);
  return <section className="management-action" aria-label={label}><p>{description}</p>{!done && <><label className="workflow-confirm"><input type="checkbox" checked={confirmed} disabled={write.busy || !!write.pending || !ready} onChange={e => setConfirmed(e.target.checked)} />我确认{label}</label><button type="button" className="button primary" disabled={!ready || !confirmed || write.busy || !!write.pending} onClick={async () => { const started = current.current; const value = await write.run(path, { ...input, confirm: true }, { operation: scope, name: name || label }, validate); if (!mounted.current || current.current !== started) return; setConfirmed(false); if (value) { setDone(true); after?.(value); } }}>{write.busy ? '正在处理…' : label}</button></>}{done && <p role="status">{label}已完成。</p>}{write.error && <p role="alert" className="inline-error">{write.error}</p>}<WorkflowRecovery noun="操作" write={write} read={read} after={() => setConfirmed(false)} /></section>;
}

