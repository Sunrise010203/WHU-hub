import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, X } from 'lucide-react';
import { useOverlayMotion } from './useOverlayMotion';

export default function NativeAction({ href, mode, children, className = 'button secondary' }: { href: string; mode?: string; children: ReactNode; className?: string }) {
  const [open, setOpen] = useState(false); const close = useRef<HTMLButtonElement>(null);
  const motion = useOverlayMotion(open), outsidePress = useRef(false);
  useEffect(() => {
    if (!motion.present) return;
    const previous = document.activeElement;
    close.current?.focus();
    const handler = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
      if (event.key !== 'Tab') return;
      const dialog = close.current?.closest('[role="dialog"]');
      const controls = dialog?.querySelectorAll<HTMLElement>('button:not(:disabled), a[href], input:not(:disabled), [tabindex="0"]');
      if (!controls?.length) return;
      const first = controls[0], last = controls[controls.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', handler);
    return () => { document.removeEventListener('keydown', handler); if (previous instanceof HTMLElement && previous.isConnected) previous.focus(); };
  }, [motion.present]);
  return <>{mode === 'gitea' ? <a className={className} href={href}>{children}</a> : <button className={className} onClick={() => setOpen(true)}>{children}</button>}{motion.present && <div className="modal-backdrop overlay-motion" data-state={motion.state} onPointerDown={event => { outsidePress.current = event.target === event.currentTarget; }} onClick={event => { if (event.target === event.currentTarget && outsidePress.current) setOpen(false); outsidePress.current = false; }}><section className="modal overlay-popup" role="dialog" aria-modal="true" aria-label="示例环境说明"><button ref={close} className="icon-button modal-close" onClick={() => setOpen(false)} aria-label="关闭说明"><X size={20} /></button><span className="section-kicker">示例环境</span><h2>协作，从连接开始。</h2><p>项目导航已提供创建项目、成员管理、问题讨论和修改审核。此处是高级 Git 协作空间入口，真实模式下连接 Gitea。</p><p className="muted">示例协作数据仅在内存中保存，重启后清空。不会创建真实 Gitea 项目或提交代码。</p><Link className="button primary" to="/help" onClick={() => setOpen(false)}>了解协作流程 <ArrowRight size={16} /></Link></section></div>}</>;
}

