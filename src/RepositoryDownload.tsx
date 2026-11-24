import { useOverlayMotion } from './useOverlayMotion';
import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Check, ChevronDown, Clipboard, Download } from 'lucide-react';
import type { RepositoryAccess } from '../shared/contracts';
import { API, request } from './api';
import { useDisplayMode } from './DisplayMode';
import './repository-download.css';

export default function RepositoryDownload({ repoId, commit }: { repoId: string; commit: string }) {
  const { mode, userId } = useDisplayMode(), details = useRef<HTMLDetailsElement>(null);
  const [open, setOpen] = useState(false), [protocol, setProtocol] = useState<'http' | 'ssh'>('http'), [copied, setCopied] = useState(false), [copyError, setCopyError] = useState(false);
  const motion = useOverlayMotion(open);
  const data = useQuery({ queryKey: ['repository-access', userId, repoId, commit], enabled: open && !!commit, retry: false, queryFn: ({ signal }) => request<RepositoryAccess>(`${API}/repos/${repoId}/access?commit=${commit}`, signal), staleTime: 0 });
  useEffect(() => { const outside = (event: PointerEvent) => { if (details.current && !details.current.contains(event.target as Node)) setOpen(false); }; document.addEventListener('pointerdown', outside); return () => document.removeEventListener('pointerdown', outside); }, []);
  useEffect(() => { setCopied(false); setCopyError(false); }, [protocol, commit]);
  const activeProtocol = protocol === 'ssh' && data.data?.sshUrl ? 'ssh' : 'http';
  const address = activeProtocol === 'ssh' ? data.data?.sshUrl : data.data?.httpUrl;
  const close = () => setOpen(false);
  return <details ref={details} className="repository-download" open={motion.present} onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); close(); details.current?.querySelector('summary')?.focus(); } }}><summary className="button secondary" aria-expanded={open} onClick={event => { event.preventDefault(); setOpen(value => !value); setCopied(false); setCopyError(false); }}><Download size={15} />{mode === 'light' ? '下载项目' : '克隆 / 下载'}<ChevronDown size={13} /></summary><div className="repository-download-menu elastic-popover overlay-motion" data-state={motion.state} aria-hidden={!open} inert={!open}>
    {data.isPending ? <p role="status">正在核对项目和版本…</p> : data.error ? <div role="alert"><p>{data.error.message}</p><button className="text-link" onClick={() => data.refetch()}>重试</button></div> : !data.data?.available ? <p>{data.data?.reason}</p> : <>
      {mode === 'professional' && <><div className="clone-protocols" role="group" aria-label="克隆协议"><button aria-pressed={activeProtocol === 'http'} onClick={() => setProtocol('http')}>{data.data.httpUrl?.startsWith('https:') ? 'HTTPS' : 'HTTP'}</button>{data.data.sshUrl && <button aria-pressed={activeProtocol === 'ssh'} onClick={() => setProtocol('ssh')}>SSH</button>}</div><label className="clone-address">克隆地址<div><input readOnly value={address || ''} onFocus={event => event.target.select()} /><button className="icon-button" aria-label="复制克隆地址" onClick={async () => { try { await navigator.clipboard.writeText(address || ''); setCopied(true); setCopyError(false); } catch { setCopyError(true); } }}>{copied ? <Check size={15} /> : <Clipboard size={15} />}</button></div></label>{copied && <p role="status">克隆地址已复制</p>}{copyError && <p role="alert">复制失败，请选择上方地址手动复制。</p>}{activeProtocol === 'ssh' && <p>SSH 克隆需先在代码服务配置公钥。</p>}</>}
      <a className="button primary" href={data.data.archiveUrl} target="_blank" rel="noopener noreferrer" onClick={close}><Download size={15} />下载项目 ZIP</a><p>固定版本 <code>{commit.slice(0, 12)}</code></p>{data.data.nativeLoginRequired && <p>私有项目由代码服务再次核对权限；可能需要登录。</p>}
    </>}
  </div></details>;
}
