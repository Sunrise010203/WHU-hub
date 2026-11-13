import { useEffect, useRef, type RefObject } from 'react';
import { useLocation } from 'react-router-dom';
import { createGlass } from './vendor/liquid-glass/glass.js';
import { MOTION_PREFERENCE_EVENT } from './Appearance';
import { selectionRefractionAllowed } from './refraction-policy';
import { WORKSPACE_RESIZE_EVENT as RESIZE_EVENT, SELECTION_MOTION_EVENT } from './interface-motion';

export function notifyWorkspaceResize() { window.dispatchEvent(new Event(RESIZE_EVENT)); }

// Local experiment only. Edge 157 is the engine tested with actual screenshot
// pixels; syntax support alone does not certify SVG backdrop rendering.
function verifiedLocalEngine() {
  return selectionRefractionAllowed({
    hostname: location.hostname, userAgent: navigator.userAgent,
    backdropSupported: CSS.supports('backdrop-filter', 'url("#selection-probe")'),
  });
}

export function useSelectionRefraction(host: RefObject<HTMLSpanElement | null>, enabled: boolean, selectedKey: string | number) {
  const route = useLocation();
  const settle = useRef<(() => void) | null>(null);
  useEffect(() => {
    const element = host.current;
    if (!enabled || !element || !verifiedLocalEngine()) return;
    const radius = element.closest('.display-mode-switch') ? 6 : 9;
    const controller = createGlass(element, {
      mode: 'frosted', radius, blur: 1.2, saturation: 1.08,
      refraction: 2.5, edge: 6, maxSurfacePixels: 32_000,
    });
    let timer: ReturnType<typeof setTimeout> | undefined;
    const preferences = [
      '(prefers-reduced-transparency: reduce)', '(prefers-contrast: more)',
      '(forced-colors: active)', '(prefers-reduced-motion: reduce)',
    ].map(query => matchMedia(query));
    const pause = () => {
      clearTimeout(timer);
      element.dataset.svgPaused = 'true';
      controller.setOptions({ mode: 'frosted', backdropVerified: false });
      controller.refresh();
      if (element.dataset.elasticMoving === 'true' || document.body.classList.contains('workspace-resizing') || document.documentElement.dataset.motion === 'reduce' || preferences.some(query => query.matches)) return;
      // Wait for the sliding/width transition and ResizeObserver to become quiet.
      timer = setTimeout(() => {
        if (element.dataset.elasticMoving === 'true' || document.body.classList.contains('workspace-resizing') || document.documentElement.dataset.motion === 'reduce' || preferences.some(query => query.matches)) return;
        controller.setOptions({ mode: 'refract', backdropVerified: true });
        element.dataset.svgPaused = 'false';
      }, 180);
    };
    const observer = new ResizeObserver(pause);
    const motion = (event: Event) => { if ((event as CustomEvent).detail === element) pause(); };
    observer.observe(element);
    window.addEventListener(RESIZE_EVENT, pause);
    window.addEventListener(SELECTION_MOTION_EVENT, motion);
    window.addEventListener(MOTION_PREFERENCE_EVENT, pause);
    preferences.forEach(query => query.addEventListener('change', pause));
    settle.current = pause;
    pause();
    return () => {
      clearTimeout(timer);
      observer.disconnect();
      window.removeEventListener(RESIZE_EVENT, pause);
      window.removeEventListener(SELECTION_MOTION_EVENT, motion);
      window.removeEventListener(MOTION_PREFERENCE_EVENT, pause);
      preferences.forEach(query => query.removeEventListener('change', pause));
      settle.current = null;
      controller.destroy();
      delete element.dataset.svgPaused;
    };
  }, [host, enabled]);
  // Shell controls survive route transitions. Refresh the absolute same-document
  // filter URL even when their dimensions and chosen item remain unchanged.
  useEffect(() => { settle.current?.(); }, [route.pathname, route.search, selectedKey]);
}
