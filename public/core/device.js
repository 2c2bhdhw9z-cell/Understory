/**
 * Touch and phone support. Nothing here changes anything for a mouse.
 *   html.touch  the main pointer is a finger (phones and tablets)
 *   html.phone  and the screen is phone sized, so one app fills it at a time
 * A finger can do what a mouse does: touch and hold = right-click, double-tap = double-click.
 * An element with data-no-longpress keeps long presses for itself (drawing surfaces, game boards).
 */
const touchQuery = matchMedia('(pointer: coarse)');
const phoneQuery = matchMedia('(pointer: coarse) and (max-width: 700px), (pointer: coarse) and (max-height: 500px)');

export const isTouch = () => touchQuery.matches;
export const isPhone = () => phoneQuery.matches;

function mark() {
  document.documentElement.classList.toggle('touch', isTouch());
  document.documentElement.classList.toggle('phone', isPhone());
}
mark();
touchQuery.addEventListener('change', mark);
phoneQuery.addEventListener('change', mark);

const HOLD_MS = 500;
const SLOP = 10;
const OWN_PRESS = 'input, textarea, select, [contenteditable=""], [contenteditable="true"], [data-no-longpress]';

let press = null; // { x, y, id, timer }
let openedAt = 0; // when our long press opened a menu
let swallowClick = false;
let restoreDrag = null;
let lastTap = null;
let nativeDouble = 0;

const cancel = () => { if (press) clearTimeout(press.timer); press = null; };
const release = () => { cancel(); restoreDrag?.(); restoreDrag = null; };
const mouse = (type, x, y, extra = {}) => new MouseEvent(type, { bubbles: true, cancelable: true, composed: true, view: window, clientX: x, clientY: y, ...extra });

addEventListener('pointerdown', (e) => {
  if (e.pointerType !== 'touch') return;
  if (!e.isPrimary) return cancel(); // a second finger: pinching, not holding
  release();
  swallowClick = false;
  // A held finger must open the menu, not start the browser's drag and drop.
  const draggable = e.target.closest?.('[draggable="true"]');
  if (draggable) {
    draggable.draggable = false;
    restoreDrag = () => { draggable.draggable = true; };
  }
  press = { x: e.clientX, y: e.clientY, id: e.pointerId };
  if (e.target.closest?.(OWN_PRESS)) return;
  const target = e.target;
  press.timer = setTimeout(() => {
    // dispatchEvent returns false when a handler took the event, which means a menu opened.
    if (!target.dispatchEvent(mouse('contextmenu', press.x, press.y, { button: 2 }))) {
      openedAt = Date.now();
      swallowClick = true; // lifting the finger must not also activate the item
    }
  }, HOLD_MS);
}, true);

addEventListener('pointermove', (e) => {
  if (press && e.pointerId === press.id && Math.hypot(e.clientX - press.x, e.clientY - press.y) > SLOP) cancel();
}, true);

addEventListener('pointercancel', (e) => { if (e.pointerType === 'touch') release(); }, true);

addEventListener('pointerup', (e) => {
  if (e.pointerType !== 'touch') return;
  const held = !press || Math.hypot(e.clientX - press.x, e.clientY - press.y) > SLOP;
  release();
  if (held || swallowClick) { lastTap = null; return; }
  const now = Date.now();
  if (lastTap && now - lastTap.at < 350 && lastTap.target === e.target && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 30) {
    lastTap = null;
    const { clientX: x, clientY: y, target } = e;
    // Browsers that already turn a double-tap into dblclick have done so before this runs. If the first
    // tap changed what is under the finger, nothing is double-clicked.
    setTimeout(() => {
      const under = document.elementFromPoint(x, y);
      if (Date.now() - nativeDouble > 500 && target.isConnected && target.contains(under)) target.dispatchEvent(mouse('dblclick', x, y));
    }, 80);
  } else lastTap = { at: now, x: e.clientX, y: e.clientY, target: e.target };
}, true);

addEventListener('dblclick', (e) => { if (e.isTrusted) nativeDouble = Date.now(); }, true);
addEventListener('scroll', cancel, true);

addEventListener('click', (e) => {
  if (!swallowClick || !e.isTrusted) return;
  swallowClick = false;
  e.preventDefault();
  e.stopPropagation();
}, true);

addEventListener('contextmenu', (e) => {
  if (!e.isTrusted) return;
  // Some Android browsers fire their own event for the same hold: keep only one.
  if (Date.now() - openedAt < 1000) { e.preventDefault(); e.stopPropagation(); }
  else cancel();
}, true);
