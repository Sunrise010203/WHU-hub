import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Check, ChevronDown, Clipboard, Download, Link2 } from 'lucide-react';
import type { RepositoryAccess } from '../shared/contracts';
import { API, request } from './api';
import { useDisplayMode } from './DisplayMode';
import './repository-download.css';

export default function RepositoryDownload({ repoId, commit, showClone = false, fixedLink, linkCopied }: { repoId: string; commit: string; showClone?: boolean; fixedLink?: () => void; linkCopied?: boolean }) {
  const { userId } = useDisplayMode();
  const details = useRef<HTMLDetailsElement>(null);
  const trigger = useRef<HTMLElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const [open, setOpen] = useState(false);
  const [protocol, setProtocol] = useState<'http' | 'ssh'>('http');
  const [copyStatus, setCopyStatus] = useState<'idle' | 'copied' | 'failed'>('idle');
  const data = useQuery({
    queryKey: ['repository-access', userId, repoId, commit],
    enabled: open && !!commit,
    queryFn: ({ signal }) => request<RepositoryAccess>(`${API}/repos/${repoId}/access?commit=${commit}`, signal),
  });

  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (!details.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);

  useLayoutEffect(() => {
    if (!open || !menu.current || !trigger.current) return;
    const surface = menu.current, anchor = trigger.current;
    surface.showPopover?.();
    const place = () => {
      const gap = 8;
      const rect = anchor.getBoundingClientRect();
      const viewportWidth = document.documentElement.clientWidth;
      const viewportHeight = document.documentElement.clientHeight;
      const width = surface.offsetWidth;
      const left = Math.max(gap, Math.min(rect.right - width, viewportWidth - width - gap));
      const below = Math.max(0, viewportHeight - rect.bottom - gap * 2);
      const above = Math.max(0, rect.top - gap * 2);
      const openUp = surface.scrollHeight > below && above > below;
      surface.style.maxHeight = `${openUp ? above : below}px`;
      surface.style.left = `${left}px`;
      surface.style.top = `${openUp ? Math.max(gap, rect.top - gap - surface.offsetHeight) : rect.bottom + gap}px`;
    };
    place();
    const resize = new ResizeObserver(place);
    resize.observe(surface);
    resize.observe(anchor);
    const reposition = (event: Event) => {
      if (event.target instanceof Node && surface.contains(event.target)) return;
      place();
    };
    window.addEventListener('resize', reposition);
    window.addEventListener('scroll', reposition, true);
    return () => {
      resize.disconnect();
      window.removeEventListener('resize', reposition);
      window.removeEventListener('scroll', reposition, true);
      surface.hidePopover?.();
    };
  }, [open]);

  useEffect(() => { setCopyStatus('idle'); }, [commit, repoId]);

  const access = data.data;
  const activeProtocol = protocol === 'ssh' && access?.sshUrl ? 'ssh' : 'http';
  const address = activeProtocol === 'ssh' ? access?.sshUrl : access?.httpUrl;
  const close = () => setOpen(false);
  const selectProtocol = (next: 'http' | 'ssh') => {
    setProtocol(next);
    setCopyStatus('idle');
  };
  return <details ref={details} className="repository-download" open={open} onKeyDown={event => {
    if (event.key === 'Escape' && open) {
      event.preventDefault();
      close();
      trigger.current?.focus();
    }
  }}>
    <summary ref={trigger} className="button secondary" aria-expanded={open} aria-controls={menuId} onClick={event => {
      event.preventDefault();
      setOpen(value => !value);
      selectProtocol('http');
    }}><Download size={15} />{showClone ? '克隆 / 下载' : '下载项目'}<ChevronDown size={13} /></summary>
    {open && <div id={menuId} ref={menu} className="repository-download-menu" popover="manual" role="group" aria-label={showClone ? '克隆及下载项目' : '下载项目'}>
      {fixedLink && <button type="button" className="button secondary narrow-fixed-link" onClick={fixedLink}>
        {linkCopied ? <Check size={15} aria-hidden="true" /> : <Link2 size={15} aria-hidden="true" />}
        {linkCopied ? '已复制链接' : '固定版本链接'}
      </button>}
      {data.isPending ? <p role="status">{commit ? '正在核对项目和版本…' : '请先等项目版本加载完成。'}</p> :
        data.error ? <div role="alert"><p>{data.error.message}</p><button type="button" className="text-link" onClick={() => void data.refetch()}>重试</button></div> :
        !access?.available ? <p>{access?.reason}</p> : <>
          {showClone && <>
            <div className="clone-protocols" role="group" aria-label="克隆协议">
              <button type="button" aria-pressed={activeProtocol === 'http'} onClick={() => selectProtocol('http')}>{access.httpUrl?.startsWith('https:') ? 'HTTPS' : 'HTTP'}</button>
              <button type="button" aria-pressed={activeProtocol === 'ssh'} disabled={!access.sshUrl} onClick={() => selectProtocol('ssh')}>SSH</button>
            </div>
            <label className="clone-address">克隆地址
              <div><input readOnly value={address || ''} onFocus={event => event.target.select()} />
                <button type="button" className="icon-button" aria-label="复制克隆地址" disabled={!address} onClick={async () => {
                  if (!address) return;
                  try {
                    await navigator.clipboard.writeText(address);
                    setCopyStatus('copied');
                  } catch { setCopyStatus('failed'); }
                }}>{copyStatus === 'copied' ? <Check size={15} /> : <Clipboard size={15} />}</button>
              </div>
            </label>
            {copyStatus === 'copied' && <p role="status">克隆地址已复制</p>}
            {copyStatus === 'failed' && <p role="alert">复制失败，请选择上方地址手动复制。</p>}
            {!access.sshUrl ? <p>此项目未提供可用的 SSH 克隆地址。</p> :
              activeProtocol === 'ssh' && <p>SSH 克隆需先在代码服务配置公钥。</p>}
          </>}
          <a className="button primary" href={access.archiveUrl} target="_blank" rel="noopener noreferrer" onClick={close}><Download size={15} />下载项目 ZIP</a>
          <p>固定版本 <code>{commit.slice(0, 12)}</code></p>
          {access.nativeLoginRequired && <p>私有项目由代码服务再次核对权限；可能需要登录。</p>}
        </>}
    </div>}
  </details>;
}
