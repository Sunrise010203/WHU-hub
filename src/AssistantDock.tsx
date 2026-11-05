import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { MessageSquare, ShieldCheck, X } from 'lucide-react';
import { ASSISTANT_SIZE_KEY, ResizeHandle, usePanelWidth, useViewportWidth } from './Workspace';
import './assistant.css';

export default function AssistantDock({ open, setOpen, title, children }: { open: boolean; setOpen: (value: boolean | ((previous: boolean) => boolean)) => void; title: string; children: ReactNode }) {
  const trigger = useRef<HTMLButtonElement>(null), panel = useRef<HTMLElement>(null), close = useRef<HTMLButtonElement>(null);
  const [targets, setTargets] = useState<{ launcher: HTMLElement; panel: HTMLElement } | null>(null);
  const [mobile, setMobile] = useState(() => window.matchMedia('(max-width: 1199px)').matches);
  const viewport = useViewportWidth();
  const [sidebarWidth, setSidebarWidth] = useState(240);
  const assistantWidth = usePanelWidth(ASSISTANT_SIZE_KEY, 380, 320, Math.min(800, Math.max(320, viewport - sidebarWidth - 640)));
  useLayoutEffect(() => {
    const sidebar = document.querySelector<HTMLElement>('.sidebar');
    if (!sidebar) return;
    const update = () => setSidebarWidth(sidebar.getBoundingClientRect().width);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(sidebar);
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => {
    const layout = targets?.panel.closest<HTMLElement>('.app-layout');
    if (!layout || !open || mobile) return;
    layout.style.setProperty('--assistant-width', `${assistantWidth.width}px`);
    return () => { layout.style.removeProperty('--assistant-width'); };
  }, [targets, open, mobile, assistantWidth.width]);
  useEffect(() => {
    const launcher = document.getElementById('file-assistant-launcher'), panel = document.getElementById('file-assistant-panel');
    if (launcher && panel) setTargets({ launcher, panel });
    const media = window.matchMedia('(max-width: 1199px)');
    const update = () => setMobile(media.matches);
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  useEffect(() => {
    if (!open || !targets) return;
    const background = mobile ? Array.from(document.querySelectorAll<HTMLElement>('.main-shell, .sidebar, .mobile-header')) : [];
    const previousInert = background.map(element => element.inert);
    const overflow = document.body.style.overflow;
    background.forEach(element => { element.inert = true; });
    if (mobile) document.body.style.overflow = 'hidden';
    close.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (!mobile && !panel.current?.contains(document.activeElement)) return;
      if (event.key === 'Escape') { event.preventDefault(); setOpen(false); }
      if (mobile && event.key === 'Tab') {
        const items = Array.from(panel.current!.querySelectorAll<HTMLElement>('button:not(:disabled), a[href], summary, textarea:not(:disabled), input:not(:disabled), [tabindex="0"]')).filter(element => element.getClientRects().length > 0);
        const first = items[0], last = items[items.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      background.forEach((element, index) => { element.inert = previousInert[index]; });
      if (mobile) document.body.style.overflow = overflow;
      trigger.current?.focus();
    };
  }, [open, mobile, targets]);
  if (!targets) return null;
  return <>{createPortal(<button ref={trigger} className="ai-launcher" aria-label={`打开 ${title}`} aria-expanded={open} aria-controls="ai-file-panel" onClick={() => setOpen(value => !value)}><MessageSquare size={16} /><span>AI 助手</span></button>, targets.launcher)}
    {open && createPortal(<>{mobile && <div className="ai-backdrop" onClick={() => setOpen(false)} aria-hidden="true" />}
    <aside ref={panel} id="ai-file-panel" className="ai-assistant" role={mobile ? 'dialog' : 'complementary'} aria-modal={mobile ? true : undefined} aria-label={title}>
    {!mobile && <ResizeHandle panel={assistantWidth} label="调整 AI 协作面板宽度" className="assistant-resize-handle" direction={-1} />}
    <header className="ai-header"><span className="ai-title"><MessageSquare size={17} /><span>{title}</span><span className="ai-readonly"><ShieldCheck size={12} />只读</span></span><button ref={close} type="button" className="icon-button" aria-label={`关闭 ${title}`} onClick={() => setOpen(false)}><X size={17} /></button></header>
    {children}</aside></>, targets.panel)}</>;
}
