import { useLayoutEffect, useState } from 'react';
import './overlay-motion.css';
import { MOTION_PREFERENCE_EVENT } from './Appearance';
import { reduceInterfaceMotion, workspaceIsResizing, WORKSPACE_RESIZE_EVENT, OVERLAY_EXIT_MS } from './interface-motion';

const reduceEffects = () => reduceInterfaceMotion() || workspaceIsResizing();

// Keep the surface and its focus/scroll guards alive until the exit finishes.
export function useOverlayMotion(open: boolean) {
  const [retained, setRetained] = useState(open), [entered, setEntered] = useState(false);
  const [reduced, setReduced] = useState(reduceEffects);
  useLayoutEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setReduced(reduceEffects());
    media.addEventListener('change', update);
    window.addEventListener(MOTION_PREFERENCE_EVENT, update);
    window.addEventListener(WORKSPACE_RESIZE_EVENT, update);
    return () => { media.removeEventListener('change', update); window.removeEventListener(MOTION_PREFERENCE_EVENT, update); window.removeEventListener(WORKSPACE_RESIZE_EVENT, update); };
  }, []);
  useLayoutEffect(() => {
    if (open) {
      setRetained(true);
      if (reduced) { setEntered(true); return; }
      let second = 0;
      const first = requestAnimationFrame(() => { second = requestAnimationFrame(() => setEntered(true)); });
      return () => { cancelAnimationFrame(first); cancelAnimationFrame(second); };
    }
    setEntered(false);
    if (reduced) { setRetained(false); return; }
    const timer = window.setTimeout(() => setRetained(false), OVERLAY_EXIT_MS);
    return () => window.clearTimeout(timer);
  }, [open, reduced]);
  return { present: open || retained, state: open && entered ? 'open' : 'closed' };
}
