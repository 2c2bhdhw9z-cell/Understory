/** Window manager: plain DOM so that one app's rendering can never disturb another window. */
import { iconSvg, escapeHtml } from '@os/ui';

const MIN_VISIBLE = 80;

export function createWindowManager(layer) {
  const windows = new Map();
  const listeners = new Set();
  let z = 10;
  let cascade = 0;

  const changed = () => { for (const fn of listeners) fn(); };
  const area = () => ({ w: layer.clientWidth, h: layer.clientHeight });

  const preview = document.createElement('div');
  preview.className = 'snap-preview hidden';
  layer.append(preview);

  function visible() { return [...windows.values()].filter((w) => !w.minimized); }
  function top() { return visible().sort((a, b) => b.z - a.z)[0] || null; }

  function focus(win) {
    if (!win) return;
    if (win.minimized) { win.minimized = false; win.el.classList.remove('hidden'); }
    if (top() !== win || !win.el.classList.contains('focused')) {
      win.z = ++z;
      win.el.style.zIndex = win.z;
    }
    for (const w of windows.values()) w.el.classList.toggle('focused', w === win);
    if (!win.el.contains(document.activeElement)) win.el.focus({ preventScroll: true });
    changed();
  }

  function refocus() {
    const next = top();
    if (next) focus(next);
    else changed();
  }

  function apply(win) {
    const s = win.el.style;
    const a = area();
    let r = win.rect;
    if (win.maximized) r = { x: 0, y: 0, w: a.w, h: a.h };
    else if (win.snapped === 'left') r = { x: 0, y: 0, w: Math.round(a.w / 2), h: a.h };
    else if (win.snapped === 'right') r = { x: Math.round(a.w / 2), y: 0, w: Math.round(a.w / 2), h: a.h };
    s.left = r.x + 'px';
    s.top = r.y + 'px';
    s.width = r.w + 'px';
    s.height = r.h + 'px';
    win.el.classList.toggle('maximized', !!win.maximized);
    win.el.classList.toggle('snapped', !!win.snapped);
  }

  function clamp(rect) {
    const a = area();
    rect.w = Math.min(rect.w, a.w);
    rect.h = Math.min(rect.h, a.h);
    rect.x = Math.min(Math.max(rect.x, MIN_VISIBLE - rect.w), a.w - MIN_VISIBLE);
    rect.y = Math.min(Math.max(rect.y, 0), Math.max(0, a.h - 40));
    return rect;
  }

  function open({ appId, title, iconUrl, width = 820, height = 560, minWidth = 320, minHeight = 220, rect, maximized = false, snapped = null }) {
    const a = area();
    const el = document.createElement('section');
    el.className = 'window';
    el.tabIndex = -1;
    el.dataset.app = appId;
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-label', title);
    el.innerHTML = `
      <header class="titlebar">
        <img class="win-icon" alt="" src="${escapeHtml(iconUrl)}">
        <span class="win-title">${escapeHtml(title)}</span>
        <div class="win-controls">
          <button type="button" data-act="min" title="Minimize" aria-label="Minimize">${iconSvg('minus', 15)}</button>
          <button type="button" data-act="max" title="Maximize" aria-label="Maximize">${iconSvg('square', 12)}</button>
          <button type="button" data-act="close" title="Close" aria-label="Close">${iconSvg('x', 15)}</button>
        </div>
      </header>
      <div class="window-body"></div>
      ${['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'].map((d) => `<div class="resize r-${d}" data-dir="${d}"></div>`).join('')}`;
    const w = Math.min(width, a.w - 24);
    const h = Math.min(height, a.h - 24);
    const offset = (cascade++ % 7) * 28;
    const win = {
      id: `w${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
      appId, el, body: el.querySelector('.window-body'), title,
      rect: clamp(rect ? { ...rect } : { x: Math.max(12, Math.round((a.w - w) / 2) - 80 + offset), y: Math.max(8, Math.round((a.h - h) / 2) - 50 + offset), w, h }),
      minWidth, minHeight, maximized, snapped, minimized: false, z: 0,
      closeGuards: new Set(), cleanups: new Set(),
    };
    windows.set(win.id, win);
    layer.append(el);
    apply(win);
    wire(win);
    focus(win);
    return win;
  }

  function wire(win) {
    const bar = win.el.querySelector('.titlebar');
    win.el.addEventListener('pointerdown', () => focus(win), true);
    win.el.querySelector('.win-controls').addEventListener('click', (e) => {
      const act = e.target.closest('button')?.dataset.act;
      if (act === 'min') minimize(win);
      if (act === 'max') toggleMaximize(win);
      if (act === 'close') close(win);
    });
    bar.addEventListener('dblclick', (e) => { if (!e.target.closest('button')) toggleMaximize(win); });
    bar.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || e.target.closest('button')) return;
      e.preventDefault();
      focus(win);
      const bounds = layer.getBoundingClientRect();
      let start = { px: e.clientX, py: e.clientY, x: win.el.offsetLeft, y: win.el.offsetTop };
      let moved = false;
      let zone = null;
      drag(bar, e, (ev) => {
        if (!moved && Math.hypot(ev.clientX - start.px, ev.clientY - start.py) < 4) return;
        if (!moved && (win.maximized || win.snapped)) {
          // Pulling a maximized window restores it under the pointer.
          const ratio = (ev.clientX - bounds.left - win.el.offsetLeft) / win.el.offsetWidth;
          win.maximized = false;
          win.snapped = null;
          win.rect.x = Math.round(ev.clientX - bounds.left - win.rect.w * ratio);
          win.rect.y = Math.max(0, Math.round(ev.clientY - bounds.top - 18));
          start = { px: ev.clientX, py: ev.clientY, x: win.rect.x, y: win.rect.y };
        }
        moved = true;
        win.rect.x = start.x + ev.clientX - start.px;
        win.rect.y = start.y + ev.clientY - start.py;
        clamp(win.rect);
        apply(win);
        const x = ev.clientX - bounds.left;
        const y = ev.clientY - bounds.top;
        zone = x < 14 ? 'left' : x > bounds.width - 14 ? 'right' : y < 6 ? 'max' : null;
        preview.className = zone ? `snap-preview ${zone}` : 'snap-preview hidden';
        preview.style.zIndex = win.z - 1;
      }, () => {
        preview.className = 'snap-preview hidden';
        if (zone === 'max') win.maximized = true;
        else if (zone) win.snapped = zone;
        apply(win);
        changed();
      });
    });
    for (const handle of win.el.querySelectorAll('.resize')) {
      handle.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        const dir = handle.dataset.dir;
        const r0 = { x: win.el.offsetLeft, y: win.el.offsetTop, w: win.el.offsetWidth, h: win.el.offsetHeight };
        win.maximized = false;
        win.snapped = null;
        drag(handle, e, (ev) => {
          const dx = ev.clientX - e.clientX;
          const dy = ev.clientY - e.clientY;
          const r = { ...r0 };
          if (dir.includes('e')) r.w = Math.max(win.minWidth, r0.w + dx);
          if (dir.includes('s')) r.h = Math.max(win.minHeight, r0.h + dy);
          if (dir.includes('w')) { r.w = Math.max(win.minWidth, r0.w - dx); r.x = r0.x + r0.w - r.w; }
          if (dir.includes('n')) { r.h = Math.max(win.minHeight, r0.h - dy); r.y = Math.max(0, r0.y + r0.h - r.h); }
          win.rect = r;
          apply(win);
        }, changed);
      });
    }
  }

  function drag(el, down, move, end) {
    el.setPointerCapture(down.pointerId);
    document.body.classList.add('dragging');
    const up = () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
      document.body.classList.remove('dragging');
      end?.();
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  }

  function minimize(win) {
    win.minimized = true;
    win.el.classList.add('hidden');
    win.el.classList.remove('focused');
    refocus();
  }

  function toggleMaximize(win) {
    win.maximized = !win.maximized;
    win.snapped = null;
    apply(win);
    changed();
  }

  function snap(win, side) {
    win.maximized = side === 'max';
    win.snapped = side === 'left' || side === 'right' ? side : null;
    apply(win);
    changed();
  }

  async function close(win) {
    if (!windows.has(win.id) || win.closing) return;
    win.closing = true;
    for (const guard of win.closeGuards) {
      try {
        if ((await guard()) === false) { win.closing = false; return; }
      } catch (e) { console.error(e); }
    }
    for (const fn of win.cleanups) { try { fn(); } catch (e) { console.error(e); } }
    windows.delete(win.id);
    win.el.remove();
    refocus();
  }

  function setTitle(win, title) {
    win.title = title;
    win.el.querySelector('.win-title').textContent = title;
    win.el.setAttribute('aria-label', title);
    changed();
  }

  addEventListener('resize', () => { for (const w of windows.values()) { clamp(w.rect); apply(w); } });

  return {
    open, close, focus, minimize, toggleMaximize, snap, setTitle, top,
    all: () => [...windows.values()],
    onChange: (fn) => { listeners.add(fn); return () => listeners.delete(fn); },
    /** Cycle focus through open windows. */
    cycle() {
      const list = [...windows.values()].sort((a, b) => a.z - b.z);
      if (list.length) focus(list[0]);
    },
    minimizeAll() {
      const shown = visible();
      if (shown.length) shown.forEach(minimize);
      else [...windows.values()].sort((a, b) => a.z - b.z).forEach(focus);
    },
  };
}
