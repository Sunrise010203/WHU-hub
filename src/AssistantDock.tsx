import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ShieldCheck, X } from 'lucide-react';
import { AssistantMark } from './AssistantChat';
import { ASSISTANT_SIZE_KEY, COLLAPSE_TREE_EVENT, ResizeHandle, usePanelWidth, useViewportWidth } from './Workspace';
import './assistant.css';
import { useOverlayMotion } from './useOverlayMotion';
import { holdOverlayBackground } from './overlay-background';

export default function AssistantDock({ open, setOpen, title, children }: { open: boolean; setOpen: (value: boolean | ((previous: boolean) => boolean)) => void; title: string; children: ReactNode }) {
  const trigger = useRef<HTMLButtonElement>(null), panel = useRef<HTMLElement>(null), close = useRef<HTMLButtonElement>(null);
  const [targets, setTargets] = useState<{ launcher: HTMLElement; panel: HTMLElement } | null>(null);
  const viewport = useViewportWidth();
  const motion = useOverlayMotion(open), outsidePress = useRef(false);
  const [space, setSpace] = useState({ sidebar: 240, tree: 0, gutters: 80 });
  const available = viewport - space.sidebar - space.tree - space.gutters - 420;
  const mobile = viewport < 1200 || available < 320;
  const assistantWidth = usePanelWidth(ASSISTANT_SIZE_KEY, 380, 320, Math.min(800, Math.max(320, available)));
  useLayoutEffect(() => {
    const content = document.getElementById('main-content');
    if (!content) return;
    let tree: Element | null = null;
    const sidebar = document.querySelector<HTMLElement>('.sidebar');
    const update = () => {
      const nextTree = content.querySelector('.file-tree');
      if (nextTree !== tree) { if (tree) observer.unobserve(tree); tree = nextTree; if (tree) observer.observe(tree); }
      const style = getComputedStyle(content);
      const next = { sidebar: sidebar?.getBoundingClientRect().width || 0, tree: tree ? tree.getBoundingClientRect().width + 9 : 0, gutters: parseFloat(style.paddingLeft) + parseFloat(style.paddingRight) + 2 };
      setSpace(previous => previous.sidebar === next.sidebar && previous.tree === next.tree && previous.gutters === next.gutters ? previous : next);
    };
    const observer = new ResizeObserver(update);
    observer.observe(content); if (sidebar) observer.observe(sidebar);
    const mutations = new MutationObserver(update);
    mutations.observe(content, { childList: true, subtree: true });
    update();
    return () => { observer.disconnect(); mutations.disconnect(); };
  }, []);
  useLayoutEffect(() => {
    const layout = targets?.panel.closest<HTMLElement>('.app-layout');
    if (!layout || !motion.present || mobile) return;
    layout.style.setProperty('--assistant-width', `${assistantWidth.width}px`);
    return () => { layout.style.removeProperty('--assistant-width'); };
  }, [targets, motion.present, mobile, assistantWidth.width]);
  useEffect(() => {
    const launcher = document.getElementById('file-assistant-launcher'), panel = document.getElementById('file-assistant-panel');
    if (launcher && panel) setTargets({ launcher, panel });
  }, []);
  useEffect(() => { if (open && targets) close.current?.focus(); }, [open, targets]);
  useEffect(() => {
    if (!motion.present || !targets) return;
    const background = mobile ? Array.from(document.querySelectorAll<HTMLElement>('.main-shell, .sidebar, .mobile-header')) : [];
    const release = holdOverlayBackground(background, mobile);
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
      release();
      trigger.current?.focus();
    };
  }, [motion.present, mobile, targets]);
  if (!targets) return null;
  return <>{createPortal(<button ref={trigger} className="ai-launcher" aria-label={`打开 ${title}`} aria-expanded={open} aria-controls="ai-file-panel" onClick={() => setOpen(value => !value)}><AssistantMark size={16} /><span>AI 助手</span></button>, targets.launcher)}
    {motion.present && createPortal(<>{mobile && <div className="ai-backdrop overlay-motion" data-state={motion.state} onPointerDown={() => { outsidePress.current = true; }} onClick={() => { if (outsidePress.current) setOpen(false); outsidePress.current = false; }} aria-hidden="true" />}
    <aside ref={panel} id="ai-file-panel" className="ai-assistant overlay-motion overlay-slide-right" data-state={motion.state} onPointerDown={() => { outsidePress.current = false; }} role={mobile ? 'dialog' : 'complementary'} aria-modal={mobile ? true : undefined} aria-label={title}>
    {!mobile && <ResizeHandle panel={assistantWidth} label="调整 AI 协作面板宽度" className="assistant-resize-handle" direction={-1} />}
    <header className="ai-header"><span className="ai-title"><AssistantMark size={17} /><span>{title}</span><span className="ai-readonly"><ShieldCheck size={12} />只读</span></span><button ref={close} type="button" className="icon-button" aria-label={`关闭 ${title}`} onClick={() => setOpen(false)}><X size={17} /></button></header>
    {space.tree > 0 && <div className="ai-reading-space"><button type="button" className="text-link" onClick={() => window.dispatchEvent(new Event(COLLAPSE_TREE_EVENT))}>收起文件目录，扩大代码区</button>{mobile && viewport >= 1200 && <p>空间不足时，助手以浮层打开；收起目录后可并排阅读。</p>}</div>}
    {children}</aside></>, targets.panel)}</>;
}
