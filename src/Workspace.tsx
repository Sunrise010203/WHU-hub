import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from 'react';
import './workspace-glass.css';
import { notifyWorkspaceResize, useSelectionRefraction } from './SelectionRefraction';
import { useSelectionBounce } from './useSelectionBounce';

export const SIDEBAR_SIZE_KEY = 'luojia:sidebar-width';
export const SIDEBAR_COLLAPSED_KEY = 'luojia:sidebar-collapsed';
export const TREE_SIZE_KEY = 'luojia:tree-width';
export const ASSISTANT_SIZE_KEY = 'luojia:assistant-width';
export const COLLAPSE_TREE_EVENT = 'luojia:collapse-file-tree';
const RESET_LAYOUT_EVENT = 'luojia:reset-layout';
const clamp = (value: number, minimum: number, maximum: number) => Math.min(maximum, Math.max(minimum, value));

export function useSidebarCollapsed() {
  const [collapsed, setCollapsed] = useState(() => {
    try { return localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === 'true'; } catch { return false; }
  });
  useEffect(() => {
    const reset = () => setCollapsed(false);
    window.addEventListener(RESET_LAYOUT_EVENT, reset);
    return () => window.removeEventListener(RESET_LAYOUT_EVENT, reset);
  }, []);
  const toggle = () => setCollapsed(previous => {
    const next = !previous;
    try { localStorage.setItem(SIDEBAR_COLLAPSED_KEY, String(next)); } catch {}
    return next;
  });
  return { collapsed, toggle };
}

export function useViewportWidth() {
  const [width, setWidth] = useState(window.innerWidth);
  useEffect(() => {
    const update = () => setWidth(window.innerWidth);
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);
  return width;
}

export function useElementWidth<T extends HTMLElement>() {
  const [element, setElement] = useState<T | null>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    if (!element) return;
    const update = () => setWidth(element.clientWidth);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, [element]);
  return { ref: setElement, width };
}

export function usePanelWidth(key: string, defaultWidth: number, minimum: number, maximum: number) {
  const [preferred, setPreferred] = useState(() => {
    try {
      const stored = localStorage.getItem(key);
      const value = stored === null ? defaultWidth : Number(stored);
      return Number.isFinite(value) ? Math.max(minimum, value) : defaultWidth;
    } catch { return defaultWidth; }
  });
  useEffect(() => {
    const reset = () => setPreferred(defaultWidth);
    window.addEventListener(RESET_LAYOUT_EVENT, reset);
    return () => window.removeEventListener(RESET_LAYOUT_EVENT, reset);
  }, [defaultWidth]);
  const resize = (value: number, persist: boolean) => {
    const next = Math.round(clamp(value, minimum, maximum));
    setPreferred(next);
    if (persist) {
      try { localStorage.setItem(key, String(next)); } catch {}
    }
  };
  return { width: clamp(preferred, minimum, maximum), resize, minimum, maximum, defaultWidth };
}

export function resetWorkspaceLayout() {
  try {
    localStorage.removeItem(SIDEBAR_SIZE_KEY);
    localStorage.removeItem(SIDEBAR_COLLAPSED_KEY);
    localStorage.removeItem(TREE_SIZE_KEY);
    localStorage.removeItem(ASSISTANT_SIZE_KEY);
  } catch {}
  window.dispatchEvent(new Event(RESET_LAYOUT_EVENT));
}

export function ResizeHandle({ panel, label, className, direction = 1 }: {
  panel: ReturnType<typeof usePanelWidth>;
  label: string;
  className: string;
  direction?: 1 | -1;
}) {
  const drag = useRef<{ startX: number; startWidth: number; currentWidth: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  useEffect(() => () => { document.body.classList.remove('workspace-resizing'); notifyWorkspaceResize(); }, []);
  const finish = (cancel = false) => {
    if (!drag.current) return;
    panel.resize(cancel ? drag.current.startWidth : drag.current.currentWidth, true);
    drag.current = null;
    setDragging(false);
    document.body.classList.remove('workspace-resizing');
    notifyWorkspaceResize();
  };
  return (
    <div
      role="separator"
      aria-label={label}
      aria-orientation="vertical"
      aria-valuemin={panel.minimum}
      aria-valuemax={panel.maximum}
      aria-valuenow={Math.round(panel.width)}
      aria-valuetext={`${Math.round(panel.width)} 像素`}
      tabIndex={0}
      className={`resize-handle ${className}${dragging ? ' is-dragging' : ''}`}
      title="拖动调整宽度，双击恢复默认。也可用左右方向键调整。"
      onPointerDown={event => {
        if (event.button !== 0 || !event.isPrimary) return;
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = { startX: event.clientX, startWidth: panel.width, currentWidth: panel.width };
        document.body.classList.add('workspace-resizing');
        notifyWorkspaceResize();
        setDragging(true);
      }}
      onPointerMove={event => {
        if (!drag.current) return;
        const width = clamp(drag.current.startWidth + (event.clientX - drag.current.startX) * direction, panel.minimum, panel.maximum);
        drag.current.currentWidth = width;
        panel.resize(width, false);
      }}
      onPointerUp={() => finish()}
      onPointerCancel={() => finish(true)}
      onLostPointerCapture={() => finish()}
      onDoubleClick={() => panel.resize(panel.defaultWidth, true)}
      onKeyDown={event => {
        const step = event.shiftKey ? 40 : 16;
        const values: Record<string, number> = {
          ArrowLeft: panel.width - step * direction,
          ArrowRight: panel.width + step * direction,
          Home: panel.minimum,
          End: panel.maximum,
        };
        if (!(event.key in values)) return;
        event.preventDefault();
        panel.resize(values[event.key], true);
      }}
    ><span className="resize-hint" aria-hidden="true">拖动调宽 · 双击恢复</span></div>
  );
}

export function SlidingSelection({ container, selectedKey, selector, glass = false }: {
  container: RefObject<HTMLElement | null>;
  selectedKey: string | number;
  selector: string;
  glass?: boolean;
}) {
  const [position, setPosition] = useState({ x: 0, y: 0, width: 0, height: 0, visible: false, animate: false });
  const previousKey = useRef(selectedKey);
  const marker = useRef<HTMLSpanElement>(null);
  useSelectionRefraction(marker, glass && position.visible, selectedKey);
  useSelectionBounce(marker, glass, position);
  const measure = useCallback((animate: boolean) => {
    const parent = container.current;
    if (!parent) return;
      const selected = parent.querySelector<HTMLElement>(selector);
      if (!selected) { setPosition(previous => ({ ...previous, visible: false })); return; }
      const target = selected.getBoundingClientRect();
      const bounds = parent.getBoundingClientRect();
      setPosition({
        x: target.left - bounds.left + parent.scrollLeft,
        y: target.top - bounds.top + parent.scrollTop,
        width: target.width,
        height: target.height,
        visible: target.width > 0 && target.height > 0,
        animate,
      });
  }, [container, selector]);
  useLayoutEffect(() => {
    measure(previousKey.current !== selectedKey);
    previousKey.current = selectedKey;
  }, [measure, selectedKey]);
  useEffect(() => {
    const parent = container.current;
    if (!parent) return;
    measure(false);
    const observer = new ResizeObserver(() => measure(false));
    observer.observe(parent);
    return () => observer.disconnect();
  }, [container, measure]);
  const style: CSSProperties = {
    width: position.width,
    height: position.height,
    transform: `translate3d(${position.x}px, ${position.y}px, 0)`,
    opacity: position.visible ? 1 : 0,
  };
  return <span ref={marker} aria-hidden="true" className={`sliding-selection${glass ? ' workspace-glass' : ''}`} data-glass-surface={glass ? 'selection' : undefined} data-ready={position.visible} data-animate={position.animate} style={style} />;
}
