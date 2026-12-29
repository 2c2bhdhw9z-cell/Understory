/** The dock: pinned and running apps, with state indicators and drag-to-reorder. */
import { html, useState, useLayoutEffect, useRef, Icon, cls } from '@os/ui';
import { apps } from './apps.js';
import { bus } from './bus.js';
import { contextMenu } from './dialogs.js';
import { AppIcon, useWindows } from './shell-common.js';
import { shellPrefs } from './shell-prefs.js';
import { CLEARINGS } from './wm.js';

const DEFAULT_PINS = ['files', 'notes', 'tasks', 'calendar', 'sheets', 'terminal', 'sketch', 'settings'];

export const dockPins = () => shellPrefs.get('pins', DEFAULT_PINS);
/** Saves the dock's pins or order and lets the dock redraw. */
export function saveDock(key, value) {
  shellPrefs.set(key, value);
  bus.emit('shell:dock');
}

/** Pinned first, then other running apps; a saved drag order wins over both. */
function arrange(members, order) {
  const result = order.filter((id) => members.includes(id));
  members.forEach((id, i) => {
    if (result.includes(id)) return;
    const before = members.slice(0, i).reverse().find((m) => result.includes(m));
    result.splice(before ? result.indexOf(before) + 1 : i === 0 ? 0 : result.length, 0, id);
  });
  return result;
}

export function Dock({ wm, manifests, openLauncher }) {
  const windows = useWindows(wm);
  const [, bump] = useState(0);
  useLayoutEffect(() => bus.on('shell:dock', () => bump((n) => n + 1)), []);
  const [drag, setDrag] = useState(null); // { id, dx, from, to, step }
  const nav = useRef();
  const dragged = useRef(false);

  const pins = dockPins();
  const order = shellPrefs.get('dockOrder', []);
  const savePins = (next) => saveDock('pins', next);
  const installed = (id) => manifests.some((m) => m.id === id);
  const members = [...new Set([...pins, ...windows.map((w) => w.appId)])].filter(installed);
  const shown = arrange(members, order).map((id) => manifests.find((m) => m.id === id));

  const windowsOf = (id) => windows.filter((w) => w.appId === id).sort((a, b) => b.z - a.z);

  const click = (app) => {
    if (dragged.current) return;
    const mine = windowsOf(app.id);
    if (!mine.length) return apps.open(app.id);
    const top = wm.top();
    if (top && top.appId === app.id && top.el.classList.contains('focused')) wm.minimize(top);
    else { wm.focus(mine.find((w) => w.clearing === wm.clearing()) || mine[0]); bus.emit('apps:wanted', { appId: app.id }); }
  };

  const menu = (e, app) => {
    const mine = windowsOf(app.id);
    contextMenu(e, [
      mine.length && app.single === false
        ? { label: 'New window', icon: 'plus', onClick: () => apps.open(app.id) }
        : { label: 'Open', icon: 'external-link', onClick: () => apps.open(app.id) },
      ...(mine.length > 1 ? mine.map((w) => ({ label: `${w.title} (Clearing ${w.clearing})`, icon: 'layers', onClick: () => wm.focus(w) })) : []),
      'separator',
      pins.includes(app.id)
        ? { label: 'Remove from dock', icon: 'pin-off', onClick: () => savePins(pins.filter((p) => p !== app.id)) }
        : { label: 'Keep in dock', icon: 'pin', onClick: () => savePins([...pins, app.id]) },
      mine.length && { label: mine.length > 1 ? 'Close all windows' : 'Close window', icon: 'x', onClick: () => mine.forEach(wm.close) },
    ]);
  };

  // Drag to reorder with plain pointer events, which behave the same in every browser.
  const startDrag = (e, id) => {
    if (e.button !== 0) return;
    const slots = [...nav.current.querySelectorAll('.dock-item[data-id]')];
    const from = slots.findIndex((el) => el.dataset.id === id);
    const rects = slots.map((el) => el.getBoundingClientRect());
    const step = rects.length > 1 ? rects[1].left - rects[0].left : rects[0].width;
    const startX = e.clientX;
    let to = from;
    dragged.current = false;
    const move = (ev) => {
      if (!dragged.current && Math.abs(ev.clientX - startX) < 6) return;
      dragged.current = true;
      // The icon stays within the row of apps, with a little slack to get past the first and last one.
      const dx = Math.max(rects[0].left - rects[from].left - 12, Math.min(ev.clientX - startX, rects.at(-1).left - rects[from].left + 12));
      const centre = rects[from].left + rects[from].width / 2 + dx;
      to = rects.filter((r, i) => i !== from && r.left + r.width / 2 < centre).length;
      setDrag({ id, dx, from, to, step });
    };
    const stop = (ev) => {
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', stop);
      removeEventListener('pointercancel', stop);
      removeEventListener('keydown', onKey, true);
      setDrag(null);
      if (ev.type === 'pointerup' && dragged.current && to !== from) {
        const next = shown.map((a) => a.id).filter((x) => x !== id);
        next.splice(to, 0, id);
        saveDock('dockOrder', next);
      }
      // The click that follows a drag must not open the app; after Esc the button is still held down.
      const release = () => setTimeout(() => { dragged.current = false; });
      if (ev.type === 'keydown') addEventListener('pointerup', release, { once: true });
      else release();
    };
    const onKey = (ev) => {
      if (ev.key !== 'Escape') return;
      ev.preventDefault();
      stop(ev);
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', stop);
    addEventListener('pointercancel', stop);
    addEventListener('keydown', onKey, true);
  };

  const shift = (i) => {
    if (!drag) return '';
    if (i === drag.from) return `transform:translateX(${drag.dx}px)`;
    if (drag.from < drag.to && i > drag.from && i <= drag.to) return `transform:translateX(${-drag.step}px)`;
    if (drag.to < drag.from && i >= drag.to && i < drag.from) return `transform:translateX(${drag.step}px)`;
    return '';
  };

  const active = wm.top();
  return html`<nav class=${cls('dock', drag && 'sorting')} ref=${nav} aria-label="Dock">
    ${shown.map((app, i) => {
      const mine = windowsOf(app.id);
      const focused = !!active && active.appId === app.id && active.el.classList.contains('focused');
      const elsewhere = mine.length > 0 && mine.every((w) => w.clearing !== wm.clearing());
      const minimized = mine.length > 0 && mine.every((w) => w.minimized);
      const where = elsewhere ? ` (in clearing ${[...new Set(mine.map((w) => w.clearing))].sort().join(', ')})` : minimized ? ' (minimized)' : '';
      return html`<button type="button" key=${app.id} data-id=${app.id} aria-label=${app.name} title=${app.name + where} style=${shift(i)}
        class=${cls('dock-item', mine.length > 0 && 'running', mine.length > 1 && 'multi', focused && 'focused', elsewhere && 'elsewhere', minimized && 'minimized', drag?.id === app.id && 'dragged')}
        onPointerDown=${(e) => startDrag(e, app.id)} onClick=${() => click(app)} onContextMenu=${(e) => menu(e, app)}>
        <${AppIcon} app=${app} />
      </button>`;
    })}
    <span class="dock-sep"></span>
    <button type="button" class="dock-item all" title="All apps (Alt+A)" aria-label="All apps" onClick=${openLauncher}><${Icon} name="grid-2x2" size=${22} /></button>
  </nav>`;
}
