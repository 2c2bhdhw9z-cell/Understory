/** State shared by every Files window: the clipboard and the items being dragged. */
export const clipboard = { mode: null, items: [] };
const listeners = new Set();

export function setClipboard(mode, items) {
  clipboard.mode = mode;
  clipboard.items = items.map(({ id, name, type, path }) => ({ id, name, type, path }));
  for (const fn of listeners) fn();
}

export function onClipboard(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export const dragging = { items: null };
export const DRAG_TYPE = 'application/x-understory-files';
