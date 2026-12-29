/** Canopy view (Alt+E): every window, grouped by clearing, as cards you can open, drag elsewhere or close. */
import { html, useState, useLayoutEffect, useRef, IconButton, cls } from '@os/ui';
import { apps } from './apps.js';
import { contextMenu } from './dialogs.js';
import { AppIcon, neighbour, useWindows } from './shell-common.js';
import { CLEARINGS } from './wm.js';
import { isPhone, isTouch } from './device.js';

/** A scaled, inert picture of what a window currently shows. */
function snapshot(win, host) {
  // A phone window fills the screen whatever size the window manager remembers.
  const width = isPhone() ? innerWidth : parseFloat(win.el.style.width) || 800;
  const height = isPhone() ? innerHeight - 44 : parseFloat(win.el.style.height) || 560;
  const content = document.createDocumentFragment();
  for (const part of win.el.children) if (!part.classList.contains('resize')) content.append(part.cloneNode(true));
  const originals = win.el.querySelectorAll('input, textarea, select, canvas');
  content.querySelectorAll('input, textarea, select, canvas').forEach((copy, i) => {
    // A copied radio button with the same name would untick the real one.
    copy.removeAttribute('name');
    copy.removeAttribute('autofocus');
    const source = originals[i];
    if (copy.tagName === 'CANVAS') {
      try { copy.getContext('2d')?.drawImage(source, 0, 0); } catch {}
    } else if (copy.tagName === 'SELECT') copy.selectedIndex = source.selectedIndex;
  });
  content.querySelectorAll('iframe, video, audio, object, embed, script').forEach((el) => el.replaceWith(Object.assign(document.createElement('div'), { className: 'canopy-media' })));
  content.querySelectorAll('[id]').forEach((el) => el.removeAttribute('id'));

  const box = document.createElement('div');
  box.className = 'canopy-snap';
  box.inert = true;
  box.setAttribute('aria-hidden', 'true');
  box.append(content);
  // The preview takes the window's own shape; very tall windows are centred instead.
  host.style.height = Math.round(Math.min(170, (host.clientWidth * height) / width)) + 'px';
  const scale = Math.min(host.clientWidth / width, host.clientHeight / height);
  Object.assign(box.style, { width: width + 'px', height: height + 'px', transform: `scale(${scale})`, left: `${Math.max(0, (host.clientWidth - width * scale) / 2)}px` });
  host.replaceChildren(box);
}

function Thumb({ win }) {
  const ref = useRef();
  useLayoutEffect(() => {
    const host = ref.current;
    try { snapshot(win, host); } catch (e) { console.warn('No preview for', win.title, e.message); }
    return () => host.replaceChildren();
  }, [win.id]);
  return html`<div class="canopy-thumb" ref=${ref}></div>`;
}

const clearingAt = (x, y) => Number(document.elementsFromPoint(x, y).find((el) => el.dataset.clearing)?.dataset.clearing) || null;

export function Canopy({ wm, close }) {
  const windows = useWindows(wm);
  const [drag, setDrag] = useState(null); // { id, x, y, over }
  const [selected, setSelected] = useState(() => wm.top()?.id);
  const root = useRef();
  const dragged = useRef(false);
  const current = wm.clearing();

  const go = (win) => { close(); wm.focus(win); };
  const goTo = (n) => { close(); wm.switchClearing(n); };

  // Keep the keyboard inside the Canopy, also after a window was moved or closed.
  const signature = windows.map((w) => `${w.id}:${w.clearing}`).join();
  useLayoutEffect(() => {
    if (document.querySelector('.modal-back')) return;
    const card = root.current.querySelector(`.canopy-open[data-win="${selected}"]`) || root.current.querySelector('.canopy-open');
    (card || root.current).focus({ preventScroll: true });
    // In a full clearing the chosen card may be further down: Delete must never hit a card out of sight.
    card?.scrollIntoView({ block: 'nearest' });
  }, [signature]);

  const startDrag = (e, win) => {
    // On a phone a finger on a card scrolls the list; touch and hold moves the window instead.
    if (e.button !== 0 || e.target.closest('.canopy-close') || (isPhone() && e.pointerType === 'touch')) return;
    const from = { x: e.clientX, y: e.clientY };
    dragged.current = false;
    const move = (ev) => {
      if (!dragged.current && Math.hypot(ev.clientX - from.x, ev.clientY - from.y) < 6) return;
      dragged.current = true;
      setDrag({ id: win.id, x: ev.clientX, y: ev.clientY, over: clearingAt(ev.clientX, ev.clientY) });
    };
    const up = (ev) => {
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', up);
      removeEventListener('pointercancel', up);
      if (!dragged.current) return;
      const over = ev.type === 'pointerup' && clearingAt(ev.clientX, ev.clientY);
      setDrag(null);
      setSelected(win.id);
      if (over) wm.moveTo(win, over);
      setTimeout(() => { dragged.current = false; });
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
    addEventListener('pointercancel', up);
  };

  const cardMenu = (e, win) => contextMenu(e, [
    { label: 'Go to window', icon: 'external-link', onClick: () => go(win) },
    'separator',
    ...CLEARINGS.map((n) => ({ label: `Move to Clearing ${n}`, checked: win.clearing === n, disabled: win.clearing === n, onClick: () => wm.moveTo(win, n) })),
    'separator',
    { label: 'Close', icon: 'x', danger: true, onClick: () => wm.close(win) },
  ]);

  const onKey = (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const cards = [...root.current.querySelectorAll('.canopy-open')];
    const active = cards.indexOf(document.activeElement);
    if (e.key.startsWith('Arrow')) neighbour(cards, cards[active], e.key)?.focus();
    else if (e.key === 'Delete' && active >= 0) {
      const win = windows.find((w) => w.id === cards[active].dataset.win);
      setSelected((cards[active + 1] || cards[active - 1])?.dataset.win);
      wm.close(win);
    } else return;
    e.preventDefault();
    e.stopPropagation();
  };

  const carried = drag && windows.find((w) => w.id === drag.id);
  return html`<div class="canopy" ref=${root} tabindex="-1" role="dialog" aria-label="Canopy view" onKeyDown=${onKey}
    onPointerDown=${(e) => e.target === e.currentTarget && close()}>
    <header class="canopy-intro">
      <h2>Canopy view</h2>
      <span class="muted small">${!windows.length ? 'No windows are open. Open an app from the dock and it will appear here.' : isTouch() ? 'Tap a window to go to it. Touch and hold to move or close it.' : 'Click a window to go to it, or drag it into another clearing.'}</span>
      <${IconButton} icon="x" title="Close Canopy view (Esc)" onClick=${close} />
    </header>
    <div class="canopy-columns">
      ${CLEARINGS.map((n) => {
        const mine = windows.filter((w) => w.clearing === n);
        return html`<section key=${n} class=${cls('canopy-column', n === current && 'current', drag?.over === n && 'over')} data-clearing=${n} aria-label=${`Clearing ${n}`}
          onClick=${(e) => !dragged.current && e.target.matches('.canopy-column, .canopy-cards, .canopy-empty') && goTo(n)}>
          <button type="button" class="canopy-head" onClick=${() => goTo(n)}><strong>Clearing ${n}</strong><span class="muted small">${n === current ? 'You are here' : isTouch() ? 'Tap to go there' : `Alt+${n}`}</span></button>
          <div class="canopy-cards">
            ${mine.map((w) => {
              const app = apps.get(w.appId);
              return html`<article key=${w.id} class=${cls('canopy-card', w.el.classList.contains('focused') && 'focused', drag?.id === w.id && 'dragging')}
                onPointerDown=${(e) => startDrag(e, w)} onContextMenu=${(e) => cardMenu(e, w)}>
                <button type="button" class="canopy-open" data-win=${w.id} aria-label=${`Go to ${w.title}`} onFocus=${() => setSelected(w.id)} onClick=${() => !dragged.current && go(w)}>
                  <${Thumb} win=${w} />
                  <span class="canopy-title">${app && html`<${AppIcon} app=${app} />`}<span class="ellipsis">${w.title}</span>${w.minimized && html`<span class="chip">Minimized</span>`}</span>
                </button>
                <${IconButton} class="canopy-close" icon="x" size=${14} title=${`Close ${w.title}`} onClick=${() => wm.close(w)} />
              </article>`;
            })}
            ${!mine.length && html`<p class="canopy-empty muted small">Nothing growing here</p>`}
          </div>
        </section>`;
      })}
    </div>
    ${carried && html`<div class="canopy-ghost" style=${`left:${drag.x}px;top:${drag.y}px`}>${carried.title}</div>`}
  </div>`;
}
