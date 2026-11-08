import { useLayoutEffect, useState } from 'react';
import './overlay-motion.css';

// Keep the surface and its focus/scroll guards alive until the exit finishes.
export function useOverlayMotion(open: boolean) {
  const [retained, setRetained] = useState(open), [entered, setEntered] = useState(false);
  const [reduced, setReduced] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  useLayoutEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setReduced(media.matches);
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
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
    const timer = window.setTimeout(() => setRetained(false), 220);
    return () => window.clearTimeout(timer);
  }, [open, reduced]);
  return { present: open || retained, state: open && entered ? 'open' : 'closed' };
}
