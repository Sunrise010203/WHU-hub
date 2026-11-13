export const WORKSPACE_RESIZE_EVENT = 'luojia:workspace-resize-state';
export const SELECTION_MOTION_EVENT = 'luojia:selection-motion-state';
export const OVERLAY_EXIT_MS = 180;

export function reduceInterfaceMotion() {
  return document.documentElement.dataset.motion === 'reduce'
    || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function workspaceIsResizing() { return document.body.classList.contains('workspace-resizing'); }
