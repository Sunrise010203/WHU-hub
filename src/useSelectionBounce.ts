import { useLayoutEffect, useRef, type RefObject } from 'react';
import { MOTION_PREFERENCE_EVENT } from './Appearance';
import { reduceInterfaceMotion, workspaceIsResizing, WORKSPACE_RESIZE_EVENT, SELECTION_MOTION_EVENT } from './interface-motion';

type Position = { x: number; y: number; visible: boolean; animate: boolean };

// Deform the decorative marker only; native links/radios retain their geometry.
export function useSelectionBounce(host: RefObject<HTMLSpanElement | null>, enabled: boolean, position: Position) {
  const active = useRef<Animation | null>(null), previous = useRef<Position | null>(null);
  const cancel = useRef<() => void>(() => {});
  useLayoutEffect(() => {
    const element = host.current, last = previous.current; previous.current = position;
    if (!element) return;
    const currentScale = getComputedStyle(element).scale;
    cancel.current();
    if (!enabled || !position.visible || !position.animate || !last || reduceInterfaceMotion() || workspaceIsResizing() || typeof element.animate !== 'function') return;
    const vertical = Math.abs(position.y - last.y) > Math.abs(position.x - last.x);
    element.dataset.elasticMoving = 'true';
    element.dataset.elasticAxis = vertical ? 'vertical' : 'horizontal';
    const notify = () => window.dispatchEvent(new CustomEvent(SELECTION_MOTION_EVENT, { detail: element }));
    notify();
    const animation = element.animate([
      { scale: currentScale === 'none' ? '1 1' : currentScale, offset: 0 },
      { scale: vertical ? '.965 1.035' : '1.045 .945', offset: .22 },
      { scale: vertical ? '1.018 .988' : '.985 1.025', offset: .62 },
      { scale: '1 1', offset: 1 },
    ], { duration: 360, easing: 'cubic-bezier(.2,.65,.3,1)', iterations: 1 });
    active.current = animation;
    const stop = () => {
      if (active.current !== animation) return;
      active.current = null; animation.onfinish = null; animation.oncancel = null; animation.cancel();
      delete element.dataset.elasticMoving; notify();
    };
    cancel.current = stop;
    animation.onfinish = stop; animation.oncancel = stop;
  }, [host, enabled, position]);

  useLayoutEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const interrupt = () => { if (reduceInterfaceMotion() || workspaceIsResizing()) cancel.current(); };
    window.addEventListener(WORKSPACE_RESIZE_EVENT, interrupt);
    window.addEventListener(MOTION_PREFERENCE_EVENT, interrupt);
    media.addEventListener('change', interrupt);
    return () => {
      cancel.current();
      window.removeEventListener(WORKSPACE_RESIZE_EVENT, interrupt);
      window.removeEventListener(MOTION_PREFERENCE_EVENT, interrupt);
      media.removeEventListener('change', interrupt);
    };
  }, []);
}
