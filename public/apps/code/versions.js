// File history: the versions the server keeps, what changed since each, and restoring one.
import { html, useState, useEffect, Button, fmt, cls } from '@os/ui';
import { nameOf } from './tree.js';

/** Line diff as [{ type: ' ' | '+' | '-', text }] turning `before` into `after`. */
export function diffLines(before, after) {
  const a = before ? before.split('\n') : [];
  const b = after ? after.split('\n') : [];
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) { endA--; endB--; }
  const x = a.slice(start, endA);
  const y = b.slice(start, endB);
  const middle = [];
  if (x.length * y.length > 4_000_000) {
    middle.push(...x.map((text) => ({ type: '-', text })), ...y.map((text) => ({ type: '+', text })));
  } else {
    const w = y.length + 1;
    const len = new Uint32Array((x.length + 1) * w);
    for (let i = x.length - 1; i >= 0; i--) {
      for (let j = y.length - 1; j >= 0; j--) len[i * w + j] = x[i] === y[j] ? len[(i + 1) * w + j + 1] + 1 : Math.max(len[(i + 1) * w + j], len[i * w + j + 1]);
    }
    let i = 0;
    let j = 0;
    while (i < x.length || j < y.length) {
      if (i < x.length && j < y.length && x[i] === y[j]) { middle.push({ type: ' ', text: x[i] }); i++; j++; }
      else if (i < x.length && (j >= y.length || len[(i + 1) * w + j] >= len[i * w + j + 1])) middle.push({ type: '-', text: x[i++] });
      else middle.push({ type: '+', text: y[j++] });
    }
  }
  return [...a.slice(0, start).map((text) => ({ type: ' ', text })), ...middle, ...a.slice(endA).map((text) => ({ type: ' ', text }))];
}

/** Keeps three lines around each change. */
export function hunks(lines, around = 3) {
  const keep = new Set();
  lines.forEach((l, i) => { if (l.type !== ' ') for (let k = i - around; k <= i + around; k++) keep.add(k); });
  const out = [];
  lines.forEach((l, i) => {
    if (keep.has(i)) out.push(l);
    else if (out.length && out[out.length - 1].type !== '…') out.push({ type: '…', text: '⋯' });
  });
  return out;
}

function History({ ctx, path, current, close }) {
  const [list, setList] = useState(null);
  const [picked, setPicked] = useState(null);
  const [text, setText] = useState(null);
  useEffect(() => {
    ctx.fs.versions(path).then((v) => { setList(v); setPicked(v[0]?.v || null); }).catch((e) => { ctx.toast(e.message); setList([]); });
  }, []);
  useEffect(() => {
    setText(null);
    let alive = true;
    if (picked) ctx.fs.readVersion(path, picked).then((t) => alive && setText(t.replace(/\r\n?/g, '\n'))).catch((e) => ctx.toast(e.message));
    return () => { alive = false; };
  }, [picked]);
  const diff = text === null ? null : diffLines(text, current);
  const added = diff?.filter((l) => l.type === '+').length || 0;
  const removed = diff?.filter((l) => l.type === '-').length || 0;
  const restore = async () => {
    try {
      await ctx.fs.restoreVersion(path, picked);
      ctx.toast(`Restored the earlier ${nameOf(path)}. The text it replaced is in History too.`);
      close(true);
    } catch (e) { ctx.toast(e.message); }
  };
  return html`<h3>History of ${nameOf(path)}</h3>
    ${list && !list.length && html`<div class="muted">No earlier versions yet. One is kept when you first change a file, then at most once a minute while you keep working.</div>`}
    ${list?.length > 0 && html`<div class="code-history">
      <div class="code-versions">
        ${list.map((v) => html`<button type="button" key=${v.v} class=${cls('list-item code-version', picked === v.v && 'active')} onClick=${() => setPicked(v.v)}>
          <span><strong>${fmt.dateTime(v.modified || v.savedAt)}</strong><br /><span class="muted small">${fmt.ago(v.modified || v.savedAt)} · ${fmt.bytes(v.size)}</span></span></button>`)}
      </div>
      <div class="code-diffbox">
        <div class="muted small">${diff === null ? 'Loading…' : added || removed ? `Since then: ${added} ${added === 1 ? 'line' : 'lines'} added, ${removed} removed` : 'Same as the current text'}</div>
        <div class="code-diff" aria-label="Changes since this version">${diff && hunks(diff).map((l) => html`<div class=${cls(l.type === '+' && 'add', l.type === '-' && 'del', l.type === '…' && 'gap')}>${l.type === '…' ? '⋯' : `${l.type} ${l.text}`}</div>`)}</div>
      </div>
    </div>`}
    <div class="actions">
      <${Button} onClick=${() => close(false)}>Close<//>
      ${list?.length > 0 && html`<${Button} variant="primary" disabled=${text === null || text === current} onClick=${restore}>Restore this version<//>`}
    </div>`;
}

export const showHistory = (ctx, { path, current }) => ctx.modal(({ close }) => html`<${History} ctx=${ctx} path=${path} current=${current} close=${close} />`, { wide: true });
