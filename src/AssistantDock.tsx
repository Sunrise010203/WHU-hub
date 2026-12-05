import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ShieldCheck, X } from 'lucide-react';
import { AssistantMark } from './AssistantChat';
import { ASSISTANT_SIZE_KEY, COLLAPSE_TREE_EVENT, ResizeHandle, usePanelWidth, useViewportWidth } from './Workspace';
import './assistant.css';
import { useOverlayMotion } from './useOverlayMotion';
import { holdOverlayBackground } from './overlay-background';

export default function AssistantDock({ open, setOpen, title, context, children }: {
  open: boolean; setOpen: (value: boolean) => void; title: string; context: string; children: ReactNode;
}) {
  const trigger = useRef<HTMLButtonElement>(null), panel = useRef<HTMLElement>(null), close = useRef<HTMLButtonElement>(null);
  const [target, setTarget] = useState<HTMLElement | null>(null);
  const viewport = useViewportWidth();
  const motion = useOverlayMotion(open), outsidePress = useRef(false), restoreFocus = useRef(false);
  const [space, setSpace] = useState({ sidebar: 240, tree: 0, gutters: 80 });
  const available = viewport - space.sidebar - space.tree - space.gutters - 420;
  const sheet = viewport <= 740;
  const modal = viewport < 1200 || available < 320;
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
    const layout = target?.closest<HTMLElement>('.app-layout');
    if (!layout || !motion.present || modal) return;
    layout.style.setProperty('--assistant-width', String(assistantWidth.width) + 'px');
    return () => { layout.style.removeProperty('--assistant-width'); };
  }, [target, motion.present, modal, assistantWidth.width]);

  useEffect(() => { setTarget(document.getElementById('workspace-assistant')); }, []);

  useLayoutEffect(() => {
    const visual = window.visualViewport, surface = panel.current;
    if (!visual || !surface || !sheet || !motion.present) return;
    const fit = () => {
      const layoutHeight = document.documentElement.clientHeight;
      const zoomed = Math.abs(visual.scale - 1) >= .01;
      surface.style.setProperty('--ai-visible-height', (zoomed ? layoutHeight : visual.height) + 'px');
      const inset = zoomed ? 0 : Math.max(0, layoutHeight - visual.height - visual.offsetTop);
      surface.style.setProperty('--ai-keyboard-inset', inset + 'px');
    };
    fit();
    visual.addEventListener('resize', fit);
    visual.addEventListener('scroll', fit);
    return () => {
      visual.removeEventListener('resize', fit);
      visual.removeEventListener('scroll', fit);
      surface.style.removeProperty('--ai-visible-height');
      surface.style.removeProperty('--ai-keyboard-inset');
    };
  }, [sheet, motion.present, target]);

  useEffect(() => {
    if (!motion.present || !target) return;
    const background = modal ? Array.from(document.querySelectorAll<HTMLElement>('.main-shell, .sidebar, .mobile-header')) : [];
    const release = holdOverlayBackground(background, modal);
    const onKey = (event: KeyboardEvent) => {
      const surface = panel.current;
      if (!surface || (!modal && !surface.contains(document.activeElement))) return;
      if (event.key === 'Escape') { event.preventDefault(); setOpen(false); }
      if (modal && event.key === 'Tab') {
        const items = Array.from(surface.querySelectorAll<HTMLElement>('button:not(:disabled), a[href], summary, textarea:not(:disabled), input:not(:disabled), select:not(:disabled), [tabindex="0"]'))
          .filter(element => element.getClientRects().length > 0);
        const first = items[0], last = items[items.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
      }
    };
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('keydown', onKey); release(); };
  }, [motion.present, modal, target, setOpen]);

  useEffect(() => {
    if (open && target) {
      restoreFocus.current = true;
      if (!panel.current?.contains(document.activeElement)) close.current?.focus({ preventScroll: true });
    } else if (!motion.present && restoreFocus.current) {
      restoreFocus.current = false;
      trigger.current?.focus({ preventScroll: true });
    }
  }, [open, modal, motion.present, target]);

  if (!target) return null;
  return createPortal(<>
    <button type="button" ref={trigger} className="ai-launcher" aria-label="打开 AI 助手" aria-description={context}
      aria-expanded={open} aria-controls={motion.present ? 'ai-file-panel' : undefined} onClick={() => setOpen(true)}>
      <AssistantMark size={18} /><span className="ai-launcher-label">AI 助手</span>
    </button>
    {motion.present && <>
      {modal && <div className="ai-backdrop overlay-motion" data-state={motion.state} onPointerDown={() => { outsidePress.current = true; }}
        onClick={() => { if (outsidePress.current) setOpen(false); outsidePress.current = false; }} aria-hidden="true" />}
      <aside ref={panel} id="ai-file-panel" className={'ai-assistant overlay-motion ' + (sheet ? 'ai-sheet' : 'overlay-slide-right')}
        data-state={motion.state} onPointerDown={() => { outsidePress.current = false; }}
        role={modal ? 'dialog' : 'complementary'} aria-modal={modal || undefined} aria-label={title}>
        {!modal && <ResizeHandle panel={assistantWidth} label="调整 AI 协作面板宽度" className="assistant-resize-handle" direction={-1} />}
        <header className="ai-header">
          <AssistantMark size={17} />
          <div className="ai-heading">
            <span className="ai-title"><span>{title}</span><span className="ai-readonly"><ShieldCheck size={12} />只读</span></span>
            <span className="ai-scope" title={context}>{context}</span>
          </div>
          <button ref={close} type="button" className="icon-button" aria-label={'关闭 ' + title} onClick={() => setOpen(false)}><X size={17} /></button>
        </header>
        {space.tree > 0 && <div className="ai-reading-space"><button type="button" className="text-link" onClick={() => window.dispatchEvent(new Event(COLLAPSE_TREE_EVENT))}>收起文件目录，扩大代码区</button>{modal && viewport >= 1200 && <p>空间不足时，助手以浮层打开；收起目录后可并排阅读。</p>}</div>}
        {children}
      </aside>
    </>}
  </>, target);
}
