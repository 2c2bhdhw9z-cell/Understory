/** Window manager: plain DOM so that one app's rendering can never disturb another window. */
import { isPhone } from './device.js';
import { iconSvg, escapeHtml } from '@os/ui';
import { contextMenu, toast } from './dialogs.js';
import { sound } from './shell-sound.js';

/** The four workspaces. Every window lives in exactly one. */
export const CLEARINGS = [1, 2, 3, 4];

const MIN_VISIBLE = 80;
const EDGE = 14; // pointer this close to a side of the screen: half-screen snap
const CORNER = 60; // and this close to the other side too: quarter snap

/** Tiles as fractions of the window area: [x, y, width, height]. */
const TILES = {
  left: [0, 0, 0.5, 1], right: [0.5, 0, 0.5, 1],
  tl: [0, 0, 0.5, 0.5], tr: [0.5, 0, 0.5, 0.5], bl: [0, 0.5, 0.5, 0.5], br: [0.5, 0.5, 0.5, 0.5],
};
const TILE_MENU = [
  ['left', 'Snap left', 'panel-left', 'Alt+Left'], ['right', 'Snap right', 'panel-right', 'Alt+Right'],
  ['tl', 'Top-left quarter', 'layout-grid'], ['tr', 'Top-right quarter', 'layout-grid'],
  ['bl', 'Bottom-left quarter', 'layout-grid'], ['br', 'Bottom-right quarter', 'layout-grid'],
];

export function createWindowManager(layer) {
  const windows = new Map();
  const listeners = new Set();
  let z = 10;
  let cascade = 0;
  let current = 1;
  let hiddenByShowDesktop = [];

  const changed = () => { for (const fn of listeners) fn(); };
  // While locked the desktop is hidden and measures 0×0; fall back to the page size so windows keep theirs.
  const area = () => ({ w: layer.clientWidth || innerWidth, h: layer.clientHeight || innerHeight - 110 });

  const preview = document.createElement('div');
  preview.className = 'snap-preview hidden';
  layer.append(preview);

  const here = (win) => win.clearing === current;
  const stack = () => [...windows.values()].sort((a, b) => a.z - b.z);
  const visible = () => stack().filter((w) => here(w) && !w.minimized);
  const top = () => visible().at(-1) || null;

  /** Minimized windows and windows of other clearings are both out of sight. */
  function paint(win) {
    win.el.classList.toggle('hidden', win.minimized);
    win.el.classList.toggle('elsewhere', !here(win));
    if (win.minimized || !here(win)) win.el.classList.remove('focused');
  }

  function raise(win) {
    win.z = ++z;
    win.el.style.zIndex = win.z;
  }

  function showClearing(n) {
    const direction = n > current ? 1 : -1;
    current = n;
    for (const w of windows.values()) paint(w);
    sound('switch');
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
      layer.animate([{ opacity: 0.25, transform: `translateX(${direction * 36}px)` }, { opacity: 1, transform: 'none' }], { duration: 180, easing: 'ease-out' });
    }
  }

  function focus(win, { quiet = false } = {}) {
    if (!win || !windows.has(win.id)) return;
    if (!here(win)) showClearing(win.clearing);
    if (win.minimized) {
      win.minimized = false;
      paint(win);
      if (!quiet) sound('open');
    }
    if (top() !== win || !win.el.classList.contains('focused')) raise(win);
    for (const w of windows.values()) w.el.classList.toggle('focused', w === win);
    if (!win.el.contains(document.activeElement)) win.el.focus({ preventScroll: true });
    changed();
  }

  /** Focuses the topmost window of the current clearing, if there is one. */
  function focusTop() {
    const next = top();
    if (next) return focus(next);
    for (const w of windows.values()) w.el.classList.remove('focused');
    if (layer.contains(document.activeElement)) document.activeElement.blur();
    changed();
  }

  function switchClearing(n) {
    if (!CLEARINGS.includes(n) || n === current) return;
    showClearing(n);
    focusTop();
  }

  function moveTo(win, n) {
    if (!windows.has(win.id) || !CLEARINGS.includes(n) || win.clearing === n) return;
    win.clearing = n;
    raise(win);
    paint(win);
    focusTop();
  }

  /** Moves a window on request and says where it went. */
  function send(win, n) {
    if (win.clearing === n) return;
    moveTo(win, n);
    sound('toggle');
    if (n !== current) toast(`${win.title} moved to Clearing ${n}.`, { action: 'Go there', onAction: () => focus(win), duration: 5000 });
  }

  function apply(win) {
    const a = area();
    let r = win.rect;
    const tile = win.maximized ? [0, 0, 1, 1] : TILES[win.snapped];
    if (tile) {
      const [fx, fy, fw, fh] = tile;
      const x = Math.round(a.w * fx);
      const y = Math.round(a.h * fy);
      r = { x, y, w: Math.round(a.w * (fx + fw)) - x, h: Math.round(a.h * (fy + fh)) - y };
    }
    Object.assign(win.el.style, { left: r.x + 'px', top: r.y + 'px', width: r.w + 'px', height: r.h + 'px' });
    win.el.classList.toggle('maximized', !!win.maximized);
    win.el.classList.toggle('snapped', !win.maximized && !!TILES[win.snapped]);
    win.el.dataset.tile = win.maximized ? 'max' : win.snapped || '';
    const max = win.el.querySelector('[data-act="max"]');
    if (max.title !== (win.maximized ? 'Restore' : 'Maximize')) {
      max.title = win.maximized ? 'Restore' : 'Maximize';
      max.innerHTML = iconSvg(win.maximized ? 'minimize-2' : 'square', 12);
    }
  }

  function clamp(rect) {
    const a = area();
    rect.w = Math.min(rect.w, a.w);
    rect.h = Math.min(rect.h, a.h);
    rect.x = Math.min(Math.max(rect.x, MIN_VISIBLE - rect.w), a.w - MIN_VISIBLE);
    rect.y = Math.min(Math.max(rect.y, 0), Math.max(0, a.h - 40));
    return rect;
  }

  function open({ appId, title, iconUrl, width = 820, height = 560, minWidth = 320, minHeight = 220, rect, maximized = false, snapped = null, minimized = false, clearing, background = false }) {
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
      // A new window opens fully above the dock: the cascade never pushes it underneath.
      rect: clamp(rect ? { ...rect } : {
        x: Math.max(12, Math.min(Math.round((a.w - w) / 2) - 80 + offset, a.w - w - 12)),
        y: Math.max(8, Math.min(Math.round((a.h - h) / 2) - 50 + offset, a.h - h - 6)),
        w, h,
      }),
      minWidth, minHeight, maximized, snapped, minimized, clearing: CLEARINGS.includes(clearing) ? clearing : current, z: 0,
      closeGuards: new Set(), cleanups: new Set(),
    };
    windows.set(win.id, win);
    layer.append(el);
    raise(win);
    apply(win);
    paint(win);
    wire(win);
    // Windows restored after a reload take their old place without stealing focus or making noise.
    if (background) changed();
    else {
      focus(win);
      sound('open');
    }
    return win;
  }

  function menu(at, win) {
    const then = (fn) => () => {
      if (!windows.has(win.id)) return;
      fn();
      if (here(win) && !win.minimized) focus(win);
    };
    if (isPhone()) {
      contextMenu(at, [
        { label: 'Home screen', icon: 'home', onClick: () => home(win) },
        { label: 'Close', icon: 'x', danger: true, onClick: () => close(win) },
      ]);
      return;
    }
    contextMenu(at, [
      { label: 'Minimize', icon: 'minus', hint: 'Alt+M', disabled: win.minimized, onClick: () => minimize(win) },
      { label: 'Maximize', icon: 'maximize-2', hint: 'Alt+Up', disabled: win.maximized, onClick: then(() => snap(win, 'max')) },
      (win.maximized || win.snapped) && { label: 'Restore size', icon: 'minimize-2', hint: 'Alt+Down', onClick: then(() => snap(win, null)) },
      'separator',
      ...TILE_MENU.map(([tile, label, icon, hint]) => ({ label, icon, hint, disabled: !win.maximized && win.snapped === tile, onClick: then(() => snap(win, tile)) })),
      'separator',
      ...CLEARINGS.map((n) => ({ label: `Move to Clearing ${n}`, checked: win.clearing === n, disabled: win.clearing === n, hint: `Alt+Shift+${n}`, onClick: () => send(win, n) })),
      'separator',
      { label: 'Close', icon: 'x', hint: 'Alt+W', danger: true, onClick: () => close(win) },
    ]);
  }

  /** Which tile a title-bar drag would drop into, from the pointer position relative to the window area. */
  function zoneAt(x, y, width, height) {
    const atLeft = x < EDGE;
    const atRight = x > width - EDGE;
    const atTop = y < 6;
    const atBottom = y > height - 6;
    const nearLeft = x < CORNER;
    const nearRight = x > width - CORNER;
    const nearTop = y < CORNER;
    const nearBottom = y > height - CORNER;
    if ((atLeft && nearTop) || (atTop && nearLeft)) return 'tl';
    if ((atRight && nearTop) || (atTop && nearRight)) return 'tr';
    if ((atLeft && nearBottom) || (atBottom && nearLeft)) return 'bl';
    if ((atRight && nearBottom) || (atBottom && nearRight)) return 'br';
    if (atLeft) return 'left';
    if (atRight) return 'right';
    if (atTop) return 'max';
    return null;
  }

  function wire(win) {
    const bar = win.el.querySelector('.titlebar');
    win.el.addEventListener('pointerdown', () => focus(win), true);
    win.el.querySelector('.win-controls').addEventListener('click', (e) => {
      const act = e.target.closest('button')?.dataset.act;
      if (act === 'min') (isPhone() ? home : minimize)(win);
      if (act === 'max') toggleMaximize(win);
      if (act === 'close') close(win);
    });
    bar.addEventListener('contextmenu', (e) => menu(e, win));
    bar.addEventListener('dblclick', (e) => { if (!e.target.closest('button') && !isPhone()) toggleMaximize(win); });
    bar.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || e.target.closest('button') || isPhone()) return;
      e.preventDefault();
      focus(win);
      const bounds = layer.getBoundingClientRect();
      const floating = { ...win.rect };
      let start = { px: e.clientX, py: e.clientY, x: win.el.offsetLeft, y: win.el.offsetTop };
      let moved = false;
      let zone = null;
      drag(bar, e, (ev) => {
        if (!moved && Math.hypot(ev.clientX - start.px, ev.clientY - start.py) < 4) return;
        if (!moved && (win.maximized || win.snapped)) {
          // Pulling a tiled window restores its floating size under the pointer.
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
        zone = zoneAt(ev.clientX - bounds.left, ev.clientY - bounds.top, bounds.width, bounds.height);
        preview.className = zone ? `snap-preview ${zone}` : 'snap-preview hidden';
        preview.style.zIndex = win.z - 1;
      }, () => {
        preview.className = 'snap-preview hidden';
        if (!moved) return;
        if (zone) {
          win.rect = floating; // "restore" goes back to where the window was before the drag
          snap(win, zone);
        } else changed();
      });
    });
    for (const handle of win.el.querySelectorAll('.resize')) {
      handle.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        const dir = handle.dataset.dir;
        const r0 = { x: win.el.offsetLeft, y: win.el.offsetTop, w: win.el.offsetWidth, h: win.el.offsetHeight };
        win.rect = { ...r0 };
        win.maximized = false;
        win.snapped = null;
        apply(win);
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

  function hide(win) {
    win.minimized = true;
    paint(win);
  }

  function minimize(win) {
    if (win.minimized) return;
    hide(win);
    sound('minimize');
    focusTop();
  }

  /** A phone shows one app at a time, so "back" hides every window of the clearing. */
  function home() {
    visible().forEach(hide);
    sound('minimize');
    focusTop();
  }

  function toggleMaximize(win) {
    snap(win, win.maximized ? null : 'max');
  }

  /** side: 'left' | 'right' | 'tl' | 'tr' | 'bl' | 'br' | 'max', or null to float. */
  function snap(win, side) {
    const before = win.maximized ? 'max' : win.snapped;
    win.maximized = side === 'max';
    win.snapped = TILES[side] ? side : null;
    apply(win);
    if (before !== side) sound(side === 'max' || !side ? 'maximize' : 'snap');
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
    sound('close');
    focusTop();
  }

  function setTitle(win, title) {
    win.title = title;
    win.el.querySelector('.win-title').textContent = title;
    win.el.setAttribute('aria-label', title);
    changed();
  }

  addEventListener('resize', () => { for (const w of windows.values()) { clamp(w.rect); apply(w); } });

  return {
    open, close, focus, focusTop, minimize, toggleMaximize, snap, setTitle, top, menu, moveTo, send, switchClearing,
    all: () => [...windows.values()],
    onChange: (fn) => { listeners.add(fn); return () => listeners.delete(fn); },
    clearing: () => current,
    /** Sets the clearing without animation, sound or focus changes (used while restoring a session). */
    setClearing(n) {
      if (!CLEARINGS.includes(n)) return;
      current = n;
      for (const w of windows.values()) paint(w);
      changed();
    },
    /** Cycle focus through the windows of this clearing. */
    cycle() {
      const list = stack().filter(here);
      if (list.length) focus(list[0]);
    },
    /** Show desktop; calling it again brings back what it hid. */
    minimizeAll() {
      const shown = visible();
      if (shown.length) {
        hiddenByShowDesktop = shown;
        shown.forEach(hide);
        sound('minimize');
        focusTop();
      } else {
        let back = hiddenByShowDesktop.filter((w) => windows.has(w.id) && here(w));
        if (!back.length) back = stack().filter(here);
        hiddenByShowDesktop = [];
        if (back.some((w) => w.minimized)) sound('open');
        back.forEach((w) => focus(w, { quiet: true }));
      }
    },
  };
}
