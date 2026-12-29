// History lives on the server, one small document per line, so two tabs or devices never overwrite
// each other. Also the !! family of shortcuts.

const COLLECTION = 'terminal-history';
const KEEP = 500;

export async function createHistory(ctx) {
  const col = ctx.db(COLLECTION);
  const entries = []; // { id, line }
  const lines = []; // the same order, shared with the shell
  let chain = Promise.resolve();
  const later = (task) => {
    chain = chain.then(task).catch((e) => console.warn('history:', e.message));
  };
  const add = (entry) => {
    entries.push(entry);
    lines.push(entry.line);
  };
  const drop = (i) => {
    entries.splice(i, 1);
    lines.splice(i, 1);
  };

  for (const doc of await col.list()) add({ id: doc.id, line: String(doc.line) });
  // Lines typed in another browser tab or on another device.
  col.subscribe((ev) => {
    if (ev.origin === ctx.window.id) return;
    const i = entries.findIndex((e) => e.id === ev.id);
    if (ev.action === 'create' && i < 0) add({ id: ev.id, line: String(ev.doc.line) });
    else if (ev.action === 'delete' && i >= 0) drop(i);
  });

  return {
    lines,
    add(line) {
      if (!line.trim() || lines.at(-1) === line) return;
      const entry = { id: `h${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`, line: line.slice(0, 4000) };
      add(entry);
      later(() => col.create(entry));
      while (entries.length > KEEP) {
        const { id } = entries[0];
        drop(0);
        later(() => col.remove(id));
      }
    },
    clear() {
      for (const { id } of entries) later(() => col.remove(id));
      entries.length = 0;
      lines.length = 0;
    },
  };
}

/** Replaces !!, !$, !3, !-2 and !word outside single quotes. Throws when nothing matches. */
export function expandHistory(line, lines) {
  let out = '';
  let single = false;
  let double = false;
  let changed = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === "'" && !double) single = !single;
    else if (c === '"' && !single) double = !double;
    else if (c === '\\' && !single) {
      out += c + (line[++i] ?? '');
      continue;
    } else if (c === '!' && !single) {
      const rest = line.slice(i + 1);
      const previous = lines.at(-1);
      const starts = i === 0 || /[\s;|&]/.test(line[i - 1]);
      let hit;
      let used = 0;
      let m;
      if (rest[0] === '!' || rest[0] === '$') {
        if (!previous) throw new Error(`!${rest[0]}: there is no earlier line`);
        hit = rest[0] === '!' ? previous : previous.trim().split(/\s+/).pop();
        used = 1;
      } else if (starts && (m = /^-?\d+/.exec(rest))) {
        hit = Number(m[0]) < 0 ? lines.at(Number(m[0])) : lines[Number(m[0]) - 1];
        if (hit === undefined) throw new Error(`!${m[0]}: no such line in history`);
        used = m[0].length;
      } else if (starts && (m = /^[A-Za-z_.][\w.\/-]*/.exec(rest))) {
        hit = lines.findLast((l) => l.startsWith(m[0]));
        if (hit === undefined) throw new Error(`!${m[0]}: no line starts with that`);
        used = m[0].length;
      }
      if (used) {
        out += hit;
        i += used;
        changed = true;
        continue;
      }
    }
    out += c;
  }
  return { line: out, changed };
}
