/** Small pieces shared by the shell's parts. */
import { html, useState, useEffect, useLayoutEffect } from '@os/ui';
import { apps } from './apps.js';
import { settings } from './state.js';

/** Re-renders on every window change and returns the open windows (oldest first). */
export function useWindows(wm) {
  const [, bump] = useState(0);
  useLayoutEffect(() => {
    const off = wm.onChange(() => bump((n) => n + 1));
    bump((n) => n + 1);
    return off;
  }, [wm]);
  return wm.all();
}

export function useNow(ms) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

export function useSettings() {
  const [, bump] = useState(0);
  useLayoutEffect(() => {
    const off = settings.subscribe(() => bump((n) => n + 1));
    bump((n) => n + 1);
    return off;
  }, []);
  return settings.get();
}

/** Closes a popover when the pointer goes down outside it (menus and dialogs opened from it do not count). */
export function useOutside(ref, close, toggleSelector) {
  useEffect(() => {
    const onDown = (e) => {
      if (ref.current?.contains(e.target) || e.target.closest?.(`.menu, .modal-back, .toasts, ${toggleSelector}`)) return;
      close();
    };
    addEventListener('pointerdown', onDown, true);
    return () => removeEventListener('pointerdown', onDown, true);
  }, []);
}

const letterIcon = (name) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><rect width="48" height="48" rx="12" fill="#3f5d47"/><text x="24" y="32" font-size="22" font-family="sans-serif" text-anchor="middle" fill="#e8efe4">${String(name || '?')[0]}</text></svg>`)}`;

/** An app's icon, with a lettered tile if it has none. */
export function AppIcon({ app }) {
  return html`<img src=${apps.iconUrl(app)} alt="" draggable="false" onError=${(e) => {
    const img = e.currentTarget;
    if (img.dataset.fallback) return;
    img.dataset.fallback = '1';
    img.src = letterIcon(app.name);
  }} />`;
}

/** Arrow-key navigation over elements laid out in a grid or columns: returns the neighbour in that direction. */
export function neighbour(elements, from, key, { linear = false } = {}) {
  if (!from) return elements[0];
  // In a flowing grid, left and right follow reading order.
  if (linear && (key === 'ArrowLeft' || key === 'ArrowRight')) {
    return elements[(elements.indexOf(from) + (key === 'ArrowLeft' ? -1 : 1) + elements.length) % elements.length];
  }
  const a = from.getBoundingClientRect();
  const centre = (r) => [r.left + r.width / 2, r.top + r.height / 2];
  const [ax, ay] = centre(a);
  const dir = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[key];
  let best = null;
  let bestScore = Infinity;
  for (const el of elements) {
    if (el === from) continue;
    const [x, y] = centre(el.getBoundingClientRect());
    const along = (x - ax) * dir[0] + (y - ay) * dir[1];
    const across = Math.abs((x - ax) * dir[1]) + Math.abs((y - ay) * dir[0]);
    if (along <= 4) continue;
    const score = along + across * 3;
    if (score < bestScore) { best = el; bestScore = score; }
  }
  return best || from;
}
