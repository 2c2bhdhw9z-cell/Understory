// The scrollback of one tab. Plain DOM and append-only, so output never disturbs the input line.

const MAX_BLOCKS = 400;
const MAX_LINES = 3000; // per command

export function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** data: { path, type } for files, or { run } | { fill } | { app, args } */
function linkButton(text, data, cls) {
  const button = element('button', cls ? `terminal-link ${cls}` : 'terminal-link', text);
  button.type = 'button';
  for (const [key, value] of Object.entries(data)) if (value !== undefined) button.dataset[key] = typeof value === 'string' ? value : JSON.stringify(value);
  return button;
}

/** Where one command writes: the same shape as the interpreter's pipe buffer, but visible. */
function createSink(block) {
  let current = null;
  let count = 0;
  let closed = false;

  const out = () => {
    if (!current || current !== block.lastElementChild) {
      current = element('div', 'terminal-out');
      block.append(current);
    }
    return current;
  };
  const cut = () => {
    closed = true;
    block.append(element('div', 'terminal-note', `… output cut at ${MAX_LINES} lines. Use head, grep or > file to see the rest.`));
  };
  /** The part of s that still fits. */
  const fit = (s) => {
    if (closed) return '';
    let at = -1;
    while ((at = s.indexOf('\n', at + 1)) >= 0) {
      if (++count >= MAX_LINES && at + 1 < s.length) return s.slice(0, at + 1);
    }
    return s;
  };
  const append = (text, node) => {
    const part = fit(text);
    if (!part) return;
    if (node) out().append(node);
    else {
      const target = out();
      if (target.lastChild?.nodeType === 3) target.lastChild.appendData(part);
      else target.append(part);
    }
    if (part.length < text.length) cut();
  };

  return {
    isTTY: true,
    write: (s) => append(String(s)),
    span(text, cls, color) {
      const node = element('span', cls, text);
      if (color) node.style.color = color;
      append(String(text), node);
    },
    link: (text, data, cls) => append(String(text), linkButton(text, data, cls)),
    /** ls in columns. items: [{ text, path, type, cls }] */
    grid(items) {
      if (closed || !items.length) return;
      const grid = element('div', 'terminal-grid');
      const longest = Math.max(...items.map((i) => i.text.length));
      grid.style.setProperty('--cell', `${Math.min(longest, 36) + 2}ch`);
      for (const item of items.slice(0, MAX_LINES)) {
        const cell = element('div');
        cell.append(linkButton(item.text, { path: item.path, type: item.type }, item.cls));
        grid.append(cell);
      }
      block.append(grid);
      if (items.length > MAX_LINES) cut();
    },
    error(text) {
      if (!closed) block.append(element('div', 'terminal-err', text));
    },
    close() { closed = true; },
  };
}

export function createScreen(root) {
  return {
    clear() { root.textContent = ''; },
    /** A new block, headed by the prompt (a node) and the typed line unless prompt is null. */
    block(prompt, typed) {
      const block = element('div', 'terminal-block');
      if (prompt) {
        const head = element('div', 'terminal-cmd');
        head.append(prompt, ' ', element('span', 'terminal-typed', typed));
        block.append(head);
      }
      root.append(block);
      while (root.childElementCount > MAX_BLOCKS) root.firstElementChild.remove();
      return createSink(block);
    },
  };
}
