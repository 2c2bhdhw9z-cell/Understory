// The garden editor: paint a puzzle, let the solver prove it can be done, then keep and play it.
import { html, useState, usePref, Button, Icon, IconButton, Segmented, cls } from '@os/ui';
import { solve, problem } from './engine.js';
import { Tree, Bloom } from './board.js';

const TOOLS = [
  ['.', 'Erase', 'eraser'], ['a', 'Amber firefly', 'sparkles'], ['A', 'Amber bloom', 'flower'],
  ['b', 'Blue firefly', 'sparkles'], ['B', 'Blue bloom', 'flower'], ['T', 'Tree', 'trees'], ['~', 'Pond', 'cloud-rain'], ['m', 'Moss', 'sprout'],
];
// The same pictures the puzzle uses, so what you paint is what you play.
const art = (c) => (c === 'T' ? html`<${Tree} />` : c === 'A' || c === 'B' ? html`<${Bloom} color=${c.toLowerCase()} />`
  : c === 'a' || c === 'b' ? html`<span class=${cls('fireflies-fly still', CLASS[c])} aria-hidden="true"><i></i></span>` : null);
const CLASS = { a: 'amber', A: 'amber', b: 'blue', B: 'blue', T: 'tree', '~': 'pond', m: 'moss' };
const WORD = { '.': 'grass', a: 'amber firefly', A: 'amber bloom', b: 'blue firefly', B: 'blue bloom', T: 'tree', '~': 'pond', m: 'moss' };

/** "Name", or "Name 2", "Name 3"... when a garden is already called that. */
export const freeName = (list, name) => {
  const taken = new Set(list.map((g) => g.name));
  let free = name;
  for (let n = 2; taken.has(free); n++) free = `${name} ${n}`;
  return free;
};

const blank = (n) => ({ w: n, h: n, rows: Array(n).fill('.'.repeat(n)) });
const resize = (d, n) => ({ w: n, h: n, rows: [...Array(n).keys()].map((y) => (d.rows[y] || '').slice(0, n).padEnd(n, '.')) });

export function Workshop({ ctx, gardens, setGardens, onBack, onPlay, openFile }) {
  const [draft, setDraft] = usePref(ctx, 'draft', blank(5));
  const [tool, setTool] = useState('a');
  const [result, setResult] = useState(null); // { text, par } for the draft as it is now
  const [busy, setBusy] = useState(false);

  const change = (next) => { setDraft(next); setResult(null); };
  const paint = (x, y) => {
    const row = draft.rows[y];
    const c = row[x] === tool ? '.' : tool;
    change({ ...draft, rows: draft.rows.map((r, i) => (i === y ? row.slice(0, x) + c + row.slice(x + 1) : r)) });
  };
  const check = (then) => {
    const why = problem(draft);
    if (why) { setResult({ text: why }); return; }
    setBusy(true);
    setTimeout(() => {
      const answer = solve(draft, { maxDepth: 14, maxStates: 200_000 });
      setBusy(false);
      let next;
      if (answer === false) next = { text: 'Too tangled to check. Try fewer fireflies or a smaller garden.' };
      else if (!answer) next = { text: 'No way to solve this one. Move something and check again.' };
      else if (!answer.moves.length) next = { text: 'Already solved: move a firefly off its bloom.' };
      else next = { text: `Solvable in ${answer.moves.length} lantern${answer.moves.length === 1 ? '' : 's'}.`, par: answer.moves.length };
      setResult(next);
      if (next.par && then) then(next.par);
    }, 30);
  };
  const keep = async (par) => {
    let n = 1;
    while (gardens.some((g) => g.name === `Garden ${n}`)) n++;
    const name = (await ctx.prompt('Name this garden', { title: 'Save garden', value: `Garden ${n}`, ok: 'Save' }))?.trim().slice(0, 40);
    if (!name) return null;
    const old = gardens.find((g) => g.name === name);
    if (old && old.rows.join() !== draft.rows.join() && !(await ctx.confirm(`You already have a garden called “${name}”. Replace it?`, { title: 'Replace garden?', ok: 'Replace', danger: true }))) return null;
    const garden = { id: Math.random().toString(36).slice(2, 9), name, w: draft.w, h: draft.h, rows: draft.rows, par };
    setGardens((list) => [...list.filter((g) => g.name !== garden.name), garden].slice(-40));
    ctx.toast(`Saved “${garden.name}”`);
    return garden;
  };
  const playNow = () => check(async (par) => {
    const same = gardens.find((g) => g.rows.join('') === draft.rows.join(''));
    const garden = same || (await keep(par));
    if (garden) onPlay(garden.id);
  });
  const share = async (g) => {
    const path = await ctx.saveFile({ defaultName: `${g.name.replace(/[/\\]/g, '-')}.fireflies`, extensions: ['.fireflies'] });
    if (!path) return;
    try {
      await ctx.fs.write(path, JSON.stringify({ name: g.name, w: g.w, h: g.h, rows: g.rows }));
      ctx.toast(`Saved to ${path}`);
    } catch (e) { ctx.toast(`Could not save: ${e.message}`); }
  };
  const pick = async () => {
    const path = await ctx.pickFile({ extensions: ['.fireflies'] });
    if (path) openFile(path);
  };
  const remove = async (g) => {
    if (await ctx.confirm(`Delete the garden “${g.name}”?`, { title: 'Delete garden', ok: 'Delete', danger: true })) setGardens((list) => list.filter((x) => x.id !== g.id));
  };

  const menu = (e, g) => {
    e.preventDefault();
    ctx.contextMenu(e, [
      { label: 'Play', icon: 'play', onClick: () => onPlay(g.id) },
      { label: 'Edit', icon: 'pencil', onClick: () => change({ w: g.w, h: g.h, rows: g.rows }) },
      { label: 'Save to Files', icon: 'share-2', onClick: () => share(g) },
      'separator',
      { label: 'Delete', icon: 'trash-2', danger: true, onClick: () => remove(g) },
    ]);
  };

  const onKey = (e) => {
    const n = Number(e.key);
    if (n >= 1 && n <= TOOLS.length) { setTool(TOOLS[n - 1][0]); return; }
    const step = { ArrowUp: -draft.w, ArrowDown: draft.w, ArrowLeft: -1, ArrowRight: 1 }[e.key];
    const i = Number(e.target.dataset.paint);
    if (step === undefined || !e.target.dataset.paint) return;
    e.preventDefault();
    e.currentTarget.querySelector(`[data-paint="${i + step}"]`)?.focus();
  };

  return html`<div class="fireflies-workshop" onKeyDown=${onKey}>
    <div class="toolbar">
      <${Button} icon="chevron-left" variant="ghost" onClick=${onBack}>Puzzles<//>
      <span class="title">Workshop</span><div class="spacer"></div>
      <${Segmented} options=${[{ value: 5, label: '5×5' }, { value: 6, label: '6×6' }, { value: 7, label: '7×7' }]} value=${draft.w} onChange=${(n) => change(resize(draft, n))} />
      <${Button} icon="trash-2" variant="ghost" onClick=${() => change(blank(draft.w))}>Clear<//>
    </div>
    <div class="fireflies-bench">
      <div class="fireflies-tools" role="toolbar" aria-label="Brush">
        ${TOOLS.map(([c, label, icon], i) => html`<button type="button" class=${cls('btn btn-small', tool === c && 'active', CLASS[c] && `ink-${CLASS[c]}`)} aria-pressed=${tool === c} title=${`${label} (${i + 1})`} onClick=${() => setTool(c)}><${Icon} name=${icon} size=${14} />${label}</button>`)}
      </div>
      <div class="fireflies-paint" style=${`--w:${draft.w}`} role="grid" aria-label="Garden being built">
        ${draft.rows.flatMap((row, y) => [...row].map((c, x) => html`<button type="button" data-paint=${y * draft.w + x}
          class=${cls('fireflies-cell', `t-${c === 'T' ? 'tree' : c === '~' ? 'pond' : c === 'm' ? 'moss' : 'grass'}`, (x + y) % 2 && 'odd')}
          aria-label=${`Row ${y + 1}, column ${x + 1}: ${WORD[c]}`} onClick=${() => paint(x, y)}>${art(c)}</button>`))}
      </div>
      <div class="row wrap fireflies-benchbtns">
        <${Button} icon="check" disabled=${busy} onClick=${() => check()}>Check<//>
        <${Button} icon="play" variant="primary" disabled=${busy} onClick=${playNow}>Save and play<//>
        <${Button} icon="save" disabled=${busy} onClick=${() => check(keep)}>Save<//>
        <${Button} icon="folder-open" variant="ghost" onClick=${pick}>Open file…<//>
        <span class="fireflies-result" role="status">${busy ? 'Checking…' : result?.text || 'Paint fireflies and as many blooms of the same colour.'}</span>
      </div>
      ${gardens.length > 0 && html`<div class="fireflies-saved"><h3>Saved gardens</h3>${gardens.map((g) => html`<div class="row fireflies-garden" key=${g.id} onContextMenu=${(e) => menu(e, g)}>
        <span class="grow ellipsis">${g.name} <span class="muted small">${g.w}×${g.h} · par ${g.par}</span></span>
        <${Button} small icon="play" onClick=${() => onPlay(g.id)}>Play<//>
        <${Button} small icon="pencil" onClick=${() => change({ w: g.w, h: g.h, rows: g.rows })}>Edit<//>
        <${Button} small icon="share-2" title="Save as a file you can send to someone" onClick=${() => share(g)}>To Files<//>
        <${IconButton} icon="trash-2" title=${`Delete ${g.name}`} onClick=${() => remove(g)} />
      </div>`)}</div>`}
    </div>
  </div>`;
}
