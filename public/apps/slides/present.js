// Full-screen presentation. Plain DOM above everything else; while it runs no key reaches the desktop.
import { bus } from '/core/bus.js';
import { isTouch } from '/core/device.js';
import { slideHTML, ensureSlideCss } from './view.js';

const h = (tag, props = {}, ...children) => {
  const el = Object.assign(document.createElement(tag), props);
  el.append(...children);
  return el;
};

const clock = (ms) => {
  const s = Math.floor(ms / 1000);
  const two = (n) => String(n).padStart(2, '0');
  return s >= 3600 ? `${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}` : `${two(Math.floor(s / 60))}:${two(s % 60)}`;
};

const bulletsOf = (s) => {
  if (!s.reveal || !['bullets', 'columns'].includes(s.layout)) return 0;
  const count = (t) => t.split('\n').filter((l) => l.trim()).length;
  return count(s.body) + (s.layout === 'columns' ? count(s.body2) : 0);
};

/** deck, start = index in deck.slides, image(path) → url, onExit(deckIndex). */
export function present({ deck, start = 0, image, onExit }) {
  ensureSlideCss();
  const list = deck.slides.map((slide, index) => ({ slide, index })).filter((x) => !x.slide.skip);
  if (!list.length) list.push({ slide: deck.slides[start], index: start });
  let at = Math.max(0, list.findIndex((x) => x.index >= start));
  let shown = 0;
  let ended = false;
  let began = Date.now();
  let typed = '';
  let wentFull = false;
  let idleTimer = null;

  const stage = h('div', { className: 'sp-stage' });
  const count = h('span', { className: 'sp-count' });
  const time = h('button', { className: 'sp-time', type: 'button', title: 'Time since you started. Click to reset (T).' });
  const btn = (label, title, fn) => h('button', { type: 'button', textContent: label, title, ariaLabel: title, onclick: fn });
  const hud = h('div', { className: 'sp-hud' },
    btn('‹', 'Previous slide', () => prev()), count, btn('›', 'Next slide', () => next()), time,
    btn('Notes', 'Speaker notes (N)', () => toggleNotes()), btn('Overview', 'All slides (G)', () => toggleGrid()),
    btn('Firefly', 'Firefly pointer (L)', () => toggleFly()), btn('Exit', 'Stop presenting (Esc)', () => exit()));
  const fly = h('div', { className: 'sp-fly' });
  const end = h('div', { className: 'sp-end', textContent: isTouch() ? 'End of the presentation. Tap to leave.' : 'End of the presentation. Press → or click to leave.' });
  const dark = h('div', { className: 'sp-dark' });
  const main = h('div', { className: 'sp-main' }, stage, end, dark, fly, hud);
  const noteText = h('div', { className: 'sp-note-text' });
  const nextBox = h('div', { className: 'sp-next' });
  const wall = h('div', { className: 'sp-clock' });
  const notes = h('aside', { className: 'sp-notes', ariaLabel: 'Speaker notes' }, wall, h('h4', { textContent: 'Speaker notes' }), noteText, h('h4', { textContent: 'Coming next' }), nextBox);
  const grid = h('div', { className: 'sp-grid', ariaLabel: 'All slides' });
  const root = h('div', { className: 'sp', tabIndex: -1, role: 'dialog', ariaLabel: 'Presentation' }, main, notes, grid);
  notes.hidden = grid.hidden = end.hidden = dark.hidden = fly.hidden = true;

  const scaleTo = (box, el) => {
    const k = Math.min(box.clientWidth / 1280, box.clientHeight / 720);
    el.style.transform = `translate(${(box.clientWidth - 1280 * k) / 2}px, ${(box.clientHeight - 720 * k) / 2}px) scale(${k})`;
  };
  const fit = () => {
    for (const el of stage.querySelectorAll('.sp-fit')) scaleTo(stage, el);
    if (!notes.hidden) fitNext();
  };
  const fitNext = () => { const el = nextBox.firstElementChild; if (el?.classList.contains('sp-fit')) el.style.transform = `scale(${nextBox.clientWidth / 1280})`; };

  const htmlFor = (s, visible) => slideHTML(s, { theme: deck.theme, image, shown: bulletsOf(s) ? visible : null, number: deck.numbers ? deck.slides.indexOf(s) + 1 : null });

  function hudText() {
    count.textContent = `${at + 1} / ${list.length}`;
    const s = list[at].slide;
    noteText.textContent = s.notes.trim() || 'No notes for this slide.';
    noteText.classList.toggle('empty', !s.notes.trim());
    const after = list[at + 1];
    nextBox.replaceChildren(after ? h('div', { className: 'sp-fit', innerHTML: htmlFor(after.slide, 0) }) : h('p', { textContent: 'This is the last slide.' }));
    fitNext();
  }

  function draw(direction = 0) {
    const s = list[at].slide;
    const kind = direction ? s.transition || deck.transition : 'none';
    const layer = h('div', { className: `sp-layer sp-${kind}${direction < 0 ? ' sp-back' : ''}` }, h('div', { className: 'sp-fit', innerHTML: htmlFor(s, shown) }));
    const old = [...stage.children];
    stage.append(layer);
    scaleTo(stage, layer.firstChild);
    if (kind === 'none') old.forEach((o) => o.remove());
    else {
      for (const o of old) o.classList.add('sp-leaving');
      setTimeout(() => old.forEach((o) => o.remove()), 550);
    }
    hudText();
  }

  function goto(i, direction, all = false) {
    ended = false;
    end.hidden = true;
    at = Math.max(0, Math.min(list.length - 1, i));
    shown = all ? bulletsOf(list[at].slide) : 0;
    draw(direction);
  }

  function next() {
    dark.hidden = true;
    if (ended) return exit();
    if (shown < bulletsOf(list[at].slide)) { shown++; return draw(0); }
    if (at < list.length - 1) return goto(at + 1, 1);
    ended = true;
    end.hidden = false;
  }

  function prev() {
    dark.hidden = true;
    if (ended) { ended = false; end.hidden = true; return; }
    if (shown > 0) { shown--; return draw(0); }
    if (at > 0) goto(at - 1, -1, true);
  }

  function toggleNotes() {
    notes.hidden = !notes.hidden;
    root.classList.toggle('with-notes', !notes.hidden);
    fit();
    tick();
  }
  function toggleGrid() {
    grid.hidden = !grid.hidden;
    if (grid.hidden) return;
    grid.replaceChildren(...list.map((x, i) => {
      const cell = h('button', { type: 'button', className: i === at ? 'active' : '', ariaLabel: `Go to slide ${i + 1}`, onclick: (e) => { e.stopPropagation(); grid.hidden = true; goto(i, 0); } },
        h('div', { className: 'sp-mini', innerHTML: htmlFor(x.slide, 99) }), h('span', { textContent: i + 1 }));
      return cell;
    }));
    grid.querySelector('.active')?.focus();
  }
  function toggleFly() { fly.hidden = !fly.hidden; root.classList.toggle('flying', !fly.hidden); }

  function tick() {
    time.textContent = clock(Date.now() - began);
    wall.textContent = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  time.onclick = () => { began = Date.now(); tick(); };

  function wake() {
    root.classList.remove('idle');
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => root.classList.add('idle'), 2500);
  }

  function onKey(e) {
    if (e.altKey && e.code === 'KeyL') return exit(); // the shell gets the key and locks
    e.stopPropagation();
    if (e.ctrlKey || e.metaKey) return; // the browser keeps its own shortcuts
    const k = e.key;
    const used = () => e.preventDefault();
    if (k === 'Escape') { used(); if (!grid.hidden) { grid.hidden = true; return; } return exit(); }
    if (/^[0-9]$/.test(k)) { used(); typed = (typed + k).slice(-3); return; }
    if (k === 'Enter' && typed) { used(); const n = Number(typed); typed = ''; if (n) goto(n - 1, 0); return; }
    typed = '';
    if (!grid.hidden && (k === 'Enter' || k === ' ' || k === 'Tab')) return; // let the focused thumbnail act
    if (['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter'].includes(k)) { used(); next(); }
    else if (['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace'].includes(k)) { used(); prev(); }
    else if (k === 'Home') { used(); goto(0, -1); }
    else if (k === 'End') { used(); goto(list.length - 1, 1, true); }
    else if (k.toLowerCase() === 'n') { used(); toggleNotes(); }
    else if (k.toLowerCase() === 'g') { used(); toggleGrid(); }
    else if (k.toLowerCase() === 'l') { used(); toggleFly(); }
    else if (k.toLowerCase() === 't') { used(); began = Date.now(); tick(); }
    else if (k.toLowerCase() === 'b' || k === '.') { used(); dark.hidden = !dark.hidden; }
  }
  const onFull = () => { if (document.fullscreenElement === root) wentFull = true; else if (wentFull) exit(); setTimeout(fit, 50); };
  const onMove = (e) => {
    wake();
    const r = main.getBoundingClientRect();
    fly.style.left = `${e.clientX - r.left}px`;
    fly.style.top = `${e.clientY - r.top}px`;
  };

  let gone = false;
  function exit() {
    if (gone) return;
    gone = true;
    offLock();
    removeEventListener('keydown', onKey, true);
    removeEventListener('resize', fit);
    document.removeEventListener('fullscreenchange', onFull);
    clearInterval(timer);
    clearTimeout(idleTimer);
    if (document.fullscreenElement === root) document.exitFullscreen().catch(() => {});
    root.remove();
    onExit?.(list[at].index);
  }

  // A finger: tap to go on, tap the left edge to go back, or swipe either way. Handled when the finger
  // lifts, because browsers drop the click of a tap that follows a swipe closely.
  let touched = null;
  let byFinger = false;
  main.addEventListener('pointerdown', (e) => {
    byFinger = e.pointerType === 'touch';
    touched = byFinger && !e.target.closest('.sp-hud') ? { x: e.clientX, y: e.clientY, at: Date.now() } : null;
  });
  main.addEventListener('pointerup', (e) => {
    const from = touched;
    touched = null;
    if (!from || !grid.hidden) return;
    const dx = e.clientX - from.x;
    const dy = e.clientY - from.y;
    let back;
    if (Math.hypot(dx, dy) <= 10) {
      if (Date.now() - from.at > 450) return; // a hold: the context menu event goes back
      back = e.clientX - main.getBoundingClientRect().left < main.clientWidth * 0.3;
    } else if (fly.hidden && Math.abs(dx) >= 40 && Math.abs(dx) > Math.abs(dy)) back = dx > 0;
    else return; // dragging the firefly about
    if (back) prev();
    else if (ended) setTimeout(exit, 350); // after the tap's click, or it would land on the editor
    else next();
  });
  main.addEventListener('click', (e) => { if (!byFinger && !e.target.closest('.sp-hud') && grid.hidden) next(); });
  main.addEventListener('contextmenu', (e) => { e.preventDefault(); if (!isTouch() || fly.hidden) prev(); });
  main.addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch') onMove(e); });
  main.addEventListener('pointermove', onMove);
  addEventListener('keydown', onKey, true);
  addEventListener('resize', fit);
  document.addEventListener('fullscreenchange', onFull);
  document.body.append(root);
  root.focus();
  root.requestFullscreen?.().catch(() => {});
  // A lock from anywhere (idle, another tab) must not leave slides over the lock screen.
  const offLock = bus.on('shell:close', exit);
  const timer = setInterval(tick, 500);
  tick();
  draw(0);
  wake();
  return { exit };
}
