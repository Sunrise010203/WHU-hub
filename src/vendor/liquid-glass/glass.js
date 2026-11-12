import { createDisplacementField, finite } from './optics.js';

const NS = 'http://www.w3.org/2000/svg';
const instances = new WeakMap();
const mapCache = new Map();
let serial = 0;
export const GLASS_PRESETS = Object.freeze({
  frosted: Object.freeze({ mode: 'frosted', radius: 24, blur: 14, saturation: 1.2 }),
  clear: Object.freeze({ mode: 'refract', radius: 28, blur: 1.2, refraction: 12, edge: 20, saturation: 1.12 }),
  solid: Object.freeze({ mode: 'solid', radius: 24 })
});

function normalize(o) {
  return {
    mode: ['frosted', 'refract', 'solid'].includes(o.mode) ? o.mode : 'frosted',
    backdropVerified: o.backdropVerified === true,
    transparency: o.transparency === 'reduce' ? 'reduce' : 'auto',
    radius: finite(o.radius, 24, 0, 1000), blur: finite(o.blur, 14, 0, 24),
    saturation: finite(o.saturation, 1.2, 0, 2),
    refraction: finite(o.refraction, 12, 0, 24), edge: finite(o.edge, 18, 2, 48),
    maxSurfacePixels: finite(o.maxSurfacePixels, 1000000, 4096, 2000000)
  };
}

function node(doc, tag, attrs = {}) {
  const n = doc.createElementNS(NS, tag);
  for (const [key, value] of Object.entries(attrs)) n.setAttribute(key, String(value));
  return n;
}

/** Client-only initializer; module imports are SSR safe. No browser sniffing.
 * backdropVerified is a deployment decision backed by a visual test; CSS.supports alone is insufficient.
 */
export function createGlass(element, options = {}) {
  if (!element?.ownerDocument?.defaultView || element.nodeType !== 1) throw new TypeError('createGlass needs a connected DOM element');
  if (/^(INPUT|IMG|BR|HR|META|LINK|AREA|EMBED|SOURCE|TRACK|WBR|SELECT|TEXTAREA)$/.test(element.tagName)) throw new TypeError('Use a non-void wrapper or a native button as the glass host');
  if (instances.has(element)) throw new Error('This element already has a glass controller');
  const doc = element.ownerDocument, win = doc.defaultView;
  if (element.getRootNode() !== doc) throw new Error('Mount in the light DOM before calling createGlass; Shadow DOM filters need a separate adapter');
  let settings = normalize(options), destroyed = false, frame = 0, svg = null, lastMapKey = '', displacement = null, mapImage = null;
  let mapProbe = null, mapStatus = 'pending';
  let generations = 0, lastState = { requested: settings.mode, renderer: 'frosted', reason: 'initializing', width: 0, height: 0 };
  const addedClass = !element.classList.contains('lg');
  const originalRenderer = element.getAttribute('data-lg-renderer');
  const vars = ['--lg-radius', '--lg-blur', '--lg-saturation'];
  const originalVars = vars.map(name => [name, element.style.getPropertyValue(name), element.style.getPropertyPriority(name)]);
  element.classList.add('lg');
  const owned = [];
  function layer(name) {
    const existing = Array.from(element.children).find(n => n.classList.contains(name));
    if (existing) return existing;
    const span = doc.createElement('span'); span.className = name; span.setAttribute('aria-hidden', 'true');
    element.prepend(span); owned.push(span); return span;
  }
  const surface = layer('lg__surface'); layer('lg__sheen');
  const originalFilter = surface.style.getPropertyValue('--lg-svg-filter');
  const originalFilterPriority = surface.style.getPropertyPriority('--lg-svg-filter');
  const queries = ['(prefers-reduced-transparency: reduce)', '(prefers-contrast: more)', '(forced-colors: active)'].map(q => win.matchMedia(q));
  const blurSupported = !!win.CSS?.supports && (win.CSS.supports('backdrop-filter', 'blur(1px)') || win.CSS.supports('-webkit-backdrop-filter', 'blur(1px)'));
  const urlSyntax = !!win.CSS?.supports && win.CSS.supports('backdrop-filter', 'url("#glass-probe")');
  const id = `lg-${++serial}-${Math.random().toString(36).slice(2, 8)}`;

  function buildFilter(w, h) {
    if (!svg) {
      svg = node(doc, 'svg', { width: 0, height: 0, 'aria-hidden': true, focusable: false, class: 'lg__defs' });
      const filter = node(doc, 'filter', { id, filterUnits: 'userSpaceOnUse', primitiveUnits: 'userSpaceOnUse', 'color-interpolation-filters': 'sRGB' });
      mapImage = node(doc, 'feImage', { x: 0, y: 0, preserveAspectRatio: 'none', result: 'raw-map' });
      const transfer = node(doc, 'feComponentTransfer', { in: 'raw-map', result: 'map' });
      for (const c of ['R', 'G']) transfer.append(node(doc, `feFunc${c}`, { type: 'linear', slope: 255 / 254, intercept: -1 / 254 }));
      displacement = node(doc, 'feDisplacementMap', { in: 'SourceGraphic', in2: 'map', xChannelSelector: 'R', yChannelSelector: 'G' });
      filter.append(mapImage, transfer, displacement); const defs = node(doc, 'defs'); defs.append(filter); svg.append(defs); element.append(svg);
    }
    const p = Math.ceil(settings.refraction + settings.blur * 3 + 2);
    const filter = displacement.parentNode;
    for (const [k, v] of Object.entries({ x: -p, y: -p, width: w + 2 * p, height: h + 2 * p })) filter.setAttribute(k, String(v));
    const radius = Math.min(settings.radius, w / 2, h / 2), edge = Math.min(settings.edge, w / 2, h / 2);
    const key = [w, h, radius, edge].join(':');
    if (lastMapKey !== key) {
      let url = mapCache.get(key);
      if (!url) {
        const field = createDisplacementField({ width: w, height: h, radius, edge });
        const canvas = doc.createElement('canvas'); canvas.width = field.width; canvas.height = field.height;
        const ctx = canvas.getContext('2d'); if (!ctx) throw new Error('2D canvas unavailable');
        const pixels = ctx.createImageData(field.width, field.height); pixels.data.set(field.data); ctx.putImageData(pixels, 0, 0);
        url = canvas.toDataURL('image/png'); mapCache.set(key, url); generations++;
        if (mapCache.size > 8) mapCache.delete(mapCache.keys().next().value);
      } else { mapCache.delete(key); mapCache.set(key, url); }
      if (mapProbe) { mapProbe.onload = null; mapProbe.onerror = null; }
      mapStatus = 'pending'; mapProbe = new win.Image();
      mapProbe.onload = () => { mapStatus = 'ready'; schedule(); };
      mapProbe.onerror = () => { mapStatus = 'blocked'; schedule(); };
      mapProbe.src = url;
      mapImage.setAttribute('href', url); lastMapKey = key;
    }
    mapImage.setAttribute('width', String(w)); mapImage.setAttribute('height', String(h));
    displacement.setAttribute('scale', String(settings.refraction * 2));
    if (mapStatus !== 'ready') return mapStatus;
    // Absolute same-document reference also works on pages with a <base href>.
    const address = doc.URL.split('#')[0] + '#' + id;
    surface.style.setProperty('--lg-svg-filter', `url("${address.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}")`);
    return 'ready';
  }

  function refresh() {
    frame = 0; if (destroyed) return;
    const w = surface.offsetWidth, h = surface.offsetHeight;
    let renderer = 'frosted', reason = 'stable-default';
    if (settings.mode === 'solid' || settings.transparency === 'reduce' || queries.some(q => q.matches)) {
      renderer = 'solid'; reason = 'preference-or-explicit';
    } else if (!blurSupported) { renderer = 'solid'; reason = 'backdrop-unavailable'; }
    else if (settings.mode === 'refract') {
      if (!settings.backdropVerified) reason = 'visual-verification-required';
      else if (!urlSyntax) reason = 'url-syntax-unavailable';
      else if (!w || !h) reason = 'not-laid-out';
      else if (w * h > settings.maxSurfacePixels || w > 8192 || h > 8192) reason = 'surface-budget';
      else {
        try {
          const status = buildFilter(w, h);
          renderer = status === 'ready' ? 'svg' : 'frosted';
          reason = status === 'ready' ? 'explicitly-verified' : `map-${status}`;
        }
        catch { renderer = 'frosted'; reason = 'map-unavailable'; }
      }
    }
    if (renderer !== 'svg') surface.style.removeProperty('--lg-svg-filter');
    element.style.setProperty('--lg-radius', `${settings.radius}px`);
    element.style.setProperty('--lg-blur', `${settings.blur}px`);
    element.style.setProperty('--lg-saturation', String(settings.saturation));
    element.setAttribute('data-lg-renderer', renderer);
    const state = { requested: settings.mode, renderer, reason, width: w, height: h, mapGenerations: generations };
    const changed = JSON.stringify(lastState) !== JSON.stringify(state); lastState = state;
    if (changed) element.dispatchEvent(new win.CustomEvent('glasschange', { detail: { ...state } }));
  }
  function schedule() { if (!destroyed && !frame) frame = win.requestAnimationFrame(refresh); }
  const observer = win.ResizeObserver ? new win.ResizeObserver(schedule) : null;
  observer?.observe(element);
  if (!observer) win.addEventListener('resize', schedule, { passive: true });
  queries.forEach(q => q.addEventListener ? q.addEventListener('change', schedule) : q.addListener(schedule));
  const controller = {
    setOptions(next = {}) { if (!destroyed) { settings = normalize({ ...settings, ...next }); schedule(); } },
    refresh: schedule,
    getState() { return { ...lastState, destroyed }; },
    destroy() {
      if (destroyed) return; destroyed = true;
      if (frame) win.cancelAnimationFrame(frame);
      if (mapProbe) { mapProbe.onload = null; mapProbe.onerror = null; mapProbe = null; }
      observer?.disconnect(); if (!observer) win.removeEventListener('resize', schedule);
      queries.forEach(q => q.removeEventListener ? q.removeEventListener('change', schedule) : q.removeListener(schedule));
      svg?.remove(); owned.forEach(n => n.remove());
      originalVars.forEach(([name, value, priority]) => value ? element.style.setProperty(name, value, priority) : element.style.removeProperty(name));
      if (originalFilter) surface.style.setProperty('--lg-svg-filter', originalFilter, originalFilterPriority); else surface.style.removeProperty('--lg-svg-filter');
      if (originalRenderer === null) element.removeAttribute('data-lg-renderer'); else element.setAttribute('data-lg-renderer', originalRenderer);
      if (addedClass) element.classList.remove('lg'); instances.delete(element);
    }
  };
  instances.set(element, controller); refresh(); return controller;
}
