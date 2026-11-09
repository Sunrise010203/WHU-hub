// Animated overlays can overlap. Release only the lease owned by this overlay;
// restoring a snapshot from another overlay would leave the page permanently inert.
const elements = new WeakMap<HTMLElement, { count: number; previous: boolean }>();
let scrollCount = 0, previousOverflow = '';
export function holdOverlayBackground(background: HTMLElement[], lockScroll = true) {
  const unique = [...new Set(background)];
  for (const element of unique) {
    const entry = elements.get(element) || { count: 0, previous: element.inert };
    entry.count++; elements.set(element, entry); element.inert = true;
  }
  if (lockScroll) { if (!scrollCount) previousOverflow = document.body.style.overflow; scrollCount++; document.body.style.overflow = 'hidden'; }
  let released = false;
  return () => {
    if (released) return; released = true;
    for (const element of unique) {
      const entry = elements.get(element); if (!entry) continue;
      if (--entry.count === 0) { element.inert = entry.previous; elements.delete(element); }
    }
    if (lockScroll && --scrollCount === 0) document.body.style.overflow = previousOverflow;
  };
}
