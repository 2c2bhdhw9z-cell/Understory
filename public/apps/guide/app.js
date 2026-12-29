// Field Guide: short chapters about Understory with buttons that do the thing, and a grove that
// grows with every discovery.
import { html, render, useState, useEffect, useRef, usePref, Button, Icon, fmt, cls } from '@os/ui';
import { art } from './art.js';
import { found, available, subscribe, start, scan, rankOf } from './tracker.js';
import { isPhone, isTouch } from '/core/device.js';

export default function mount(el, ctx) {
  if (!document.getElementById('css-guide')) document.head.append(Object.assign(document.createElement('link'), { id: 'css-guide', rel: 'stylesheet', href: '/apps/guide/style.css' }));
  render(html`<${Guide} ctx=${ctx} />`, el);
  return () => render(null, el);
}

const CHAPTERS = [
  { id: 'grove', title: 'Your grove', icon: 'trees' },
  { id: 'garden', title: 'The Garden', icon: 'sprout', art: [['fern'], ['mushroom'], ['flower'], ['bush'], ['butterfly']],
    intro: 'Your desktop is a forest floor, and what you make takes root on it.',
    text: ['Notes grow as ferns, tasks as mushrooms, files as flowers and events as berry bushes. Newer things join them as you work.', 'Point at a plant to see what it is. Click it to open it. The sky follows your own clock, and fireflies come out after dark.'] },
  { id: 'forage', title: 'Forage', icon: 'search', art: [['bird'], ['bush', '#ab9ae8'], ['fern'], ['pebble'], ['acorn']],
    intro: 'One box finds everything: press Ctrl+K anywhere.',
    text: ['Type part of a name to find an app, a file, a note, a task or an event. Arrows choose, Enter opens.', 'It also works out sums, converts units and runs commands such as “new note”, “new task”, “switch theme” and “lock”.'] },
  { id: 'clearings', title: 'Clearings and Canopy', icon: 'layers', art: [['pine'], ['fireflies'], ['oak'], ['owl'], ['snail']],
    intro: 'Four clearings are four desks. The canopy is the view over all of them.',
    text: ['Press Alt+1 to Alt+4 to walk between clearings, and Alt+Shift with the number to take the focused window along.', 'Alt+E shows every window from above. Drag a window to a side or corner to snap it, or to the top to fill the screen.'] },
  { id: 'roots', title: 'Roots and Mycelium', icon: 'waypoints', art: [['mushroom', '#ab9ae8'], ['roots'], ['sapling'], ['web'], ['mushroom']],
    intro: 'Any two things can be tied together: a note to a task, a person to an event, a file to anything.',
    text: ['Look for “Roots” under an open note, task or event and add a link. Each end then leads to the other.'] },
  { id: 'rings', title: 'Rings: nothing is lost', icon: 'history', art: [['stump'], ['compost'], ['acorn'], ['sapling'], ['stump']],
    intro: 'Saved files remember older versions and deleted files wait in the trash.',
    text: ['In Files, right-click a file and choose Version history to read or restore an earlier one. Deleting moves things to the trash first.'] },
  { id: 'home', title: 'Make it yours', icon: 'sun', art: [['moon'], ['lantern'], ['fireflies'], ['flower', '#e07a9d'], ['pine']],
    intro: 'Choose the light you work in. Everything here applies at once and follows you to any browser.',
    text: ['Locking keeps your windows where they are and asks for your password. A reload does not get past it.'] },
  { id: 'apps', title: 'The apps', icon: 'grid-2x2', art: [['flower'], ['flower', '#8cc474'], ['flower', '#ab9ae8'], ['flower', '#e07a9d'], ['flower', '#6cbfdc']],
    intro: 'Everything saves by itself. Open any of them from here.', text: [] },
  { id: 'keys', title: 'Shortcuts', icon: 'zap', art: [['stream'], ['pine'], ['lantern'], ['pebble'], ['stream']],
    intro: 'A few keys take you almost anywhere.', text: [] },
  { id: 'all', title: 'All discoveries', icon: 'compass' },
];

/** The same things for a finger, which has no Ctrl key and no mouse. */
const TOUCH = {
  grove: { tap: true },
  garden: { text: ['Notes grow as ferns, tasks as mushrooms, files as flowers and events as berry bushes. Newer things join them as you work.', 'Tap a plant to open it, or touch and hold it for a menu. The sky follows your own clock, and fireflies come out after dark.'] },
  forage: { intro: 'One box finds everything: tap the search button at the top.', text: ['Type part of a name to find an app, a file, a note, a task or an event, then tap a result.', 'It also works out sums, converts units and runs commands such as “new note”, “new task”, “switch theme” and “lock”.'] },
  clearings: { text: ['Tap the layers button at the top to see your open apps. Tap a clearing’s name to walk there, or touch and hold an app to move it to another clearing.', 'On a phone each app fills the screen: ‹ goes home and × closes it.'], wide: ['Tap 1 to 4 at the top to walk between clearings. Touch and hold a number to move the focused window there.', 'The layers button shows every window from above. Drag a window to a side or corner to snap it, or to the top to fill the screen.'] },
  rings: { text: ['In Files, touch and hold a file and choose Version history to read or restore an earlier one. Deleting moves things to the trash first.'] },
  keys: { title: 'Touch moves', intro: 'A few moves take you almost anywhere.' },
};
const chapterFor = (c) => {
  const t = isTouch() && TOUCH[c.id];
  return t ? { ...c, ...t, text: (!isPhone() && t.wide) || t.text || c.text } : c;
};
const howTo = (d) => (isPhone() && d.phone) || (isTouch() && d.touch) || d.how;
const moves = () => [['Tap', 'Open or choose'], ['Touch and hold', 'A menu for what is under your finger'], ['Double-tap', 'Open, as a double-click does'],
  isPhone() && ['‹', 'Back to the home screen'], ['Layers button', 'Open apps and clearings'], ['Search button', 'Find and do anything'], ['Grid button', 'All apps'], ['Your initial', 'Lock, settings, sign out']].filter(Boolean);

const KEYS = [['Ctrl+K', 'Forage: find and do anything'], ['Ctrl+/', 'Every shortcut on one sheet'], ['Alt+A', 'All apps'], ['Alt+E', 'Canopy view'],
  ['Alt+1 … 4', 'Go to a clearing'], ['Alt+Left / Right', 'Snap the window'], ['Alt+Up', 'Maximize or restore'], ['Alt+D', 'Show the desktop'], ['Alt+W', 'Close the window'], ['Alt+L', 'Lock the screen']];

/** The same keys a person would press, so the shell does exactly what it always does. */
const press = (code, key, { alt = false, shift = false } = {}) => dispatchEvent(new KeyboardEvent('keydown', { code, key, altKey: alt, shiftKey: shift, bubbles: true, cancelable: true }));

function Ring({ done, total }) {
  const r = 34;
  const c = 2 * Math.PI * r;
  const f = total ? done / total : 0;
  return html`<div class="guide-ring" role="progressbar" aria-label="Discoveries found" aria-valuenow=${done} aria-valuemin="0" aria-valuemax=${total}>
    <svg viewBox="0 0 80 80" width="84" height="84"><circle cx="40" cy="40" r=${r} class="track"/>
      <circle cx="40" cy="40" r=${r} class="fill" stroke-dasharray=${`${c * f} ${c}`} transform="rotate(-90 40 40)"/></svg>
    <div><strong>${done}</strong><small>of ${total}</small></div></div>`;
}

const Scene = ({ pieces }) => html`<svg class="guide-scene" viewBox="0 0 600 130" aria-hidden="true" dangerouslySetInnerHTML=${{ __html:
  `<path class="hill" d="M0 112C120 80 230 120 350 100S520 84 600 104V130H0Z"/>${pieces.map(([name, color], i) => `<g transform="translate(${80 + i * 110} ${i % 2 ? 112 : 116})">${art(name, color)}</g>`).join('')}` }}></svg>`;

function Grove({ list, got, picked, onPick }) {
  const body = (d) => `<title>${d.title}${got[d.id] ? '' : ' (not found yet)'}</title>${art(d.art, d.color)}`;
  return html`<div class="guide-grovebox"><svg class="guide-grove" viewBox="0 0 900 310" role="group" aria-label="Your grove">
    <defs><linearGradient id="guide-sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" class="sky1"/><stop offset="1" class="sky2"/></linearGradient></defs>
    <rect width="900" height="310" fill="url(#guide-sky)"/>
    <path class="hill far" d="M0 190C130 130 250 180 390 160S640 120 760 160 860 160 900 150V310H0Z"/>
    <path class="hill near" d="M0 232C160 204 300 244 470 228S740 214 900 234V310H0Z"/>
    ${[...list].sort((a, b) => a.at[1] - b.at[1]).map((d) => html`<g key=${d.id} transform=${`translate(${d.at[0]} ${d.at[1]}) scale(${d.at[2]})`}
      class=${cls('guide-plot', got[d.id] ? 'found' : 'unfound', picked === d.id && 'picked')} data-discovery=${d.id}
      role="button" tabindex="0" aria-label=${`${d.title}: ${got[d.id] ? 'found' : 'not found yet'}`}
      onClick=${() => onPick(d.id)} onKeyDown=${(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPick(d.id); } }}
      dangerouslySetInnerHTML=${{ __html: `${isTouch() ? '<circle cy="-14" r="30" fill="transparent"/>' : ''}<g class="guide-grow">${body(d)}</g>` }}></g>`)}
  </svg></div>`;
}

function Finds({ list, got, onTry, heading }) {
  if (!list.length) return null;
  return html`<section class="guide-finds">
    ${heading && html`<h3>${heading}</h3>`}
    <ul>${list.map((d) => html`<li key=${d.id} class=${cls(got[d.id] && 'done')} data-find=${d.id}>
      <span class="guide-tick" aria-label=${got[d.id] ? 'Found' : 'Not found yet'}>${got[d.id] ? html`<${Icon} name="check" size=${14} />` : ''}</span>
      <span class="grow"><strong>${d.title}</strong><span class="muted small">${howTo(d)}</span></span>
      ${got[d.id] ? html`<span class="muted small guide-when">${fmt.ago(got[d.id])}</span>` : html`<${Button} small title=${`Try it: ${d.title}`} onClick=${() => onTry(d.act)}>Try it<//>`}
    </li>`)}</ul>
  </section>`;
}

/** Pick two of your own things and link them, right here. */
function TieRoot({ ctx }) {
  const [items, setItems] = useState(null);
  const [a, setA] = useState('');
  const [b, setB] = useState('');
  const [tied, setTied] = useState(null);
  const load = async () => {
    const out = [];
    for (const [collection, label, field] of [['notes', 'Note', 'title'], ['tasks', 'Task', 'title'], ['events', 'Event', 'title'], ['contacts', 'Person', 'name']]) {
      const docs = await ctx.db(collection).list().catch(() => []);
      out.push(...docs.filter((d) => !d.trashed).sort((x, y) => y.updatedAt - x.updatedAt).slice(0, 15)
        .map((d) => ({ ref: `doc:${collection}:${d.id}`, name: `${label}: ${d[field] || 'Untitled'}` })));
    }
    const files = (await ctx.fs.all().catch(() => [])).filter((f) => f.type === 'file').sort((x, y) => y.modified - x.modified).slice(0, 15);
    out.push(...files.map((f) => ({ ref: `file:${f.id}`, name: `File: ${f.name}` })));
    setItems(out);
  };
  useEffect(() => {
    load();
    const offs = ['db:notes', 'db:tasks', 'db:events', 'db:contacts', 'fs'].map((t) => ctx.on(t, () => setTimeout(load, 100)));
    return () => offs.forEach((off) => off());
  }, []);
  const tie = async () => {
    try {
      await ctx.api.post('/api/links', { a, b });
      setTied(`${items.find((i) => i.ref === a)?.name} ↔ ${items.find((i) => i.ref === b)?.name}`);
      setA(''); setB('');
      scan();
    } catch (e) { ctx.toast(e.message); }
  };
  const select = (label, value, set, other) => html`<select class="input" aria-label=${label} value=${value} onChange=${(e) => set(e.target.value)}>
    <option value="">${label}…</option>${items.filter((i) => i.ref !== other).map((i) => html`<option key=${i.ref} value=${i.ref}>${i.name}</option>`)}</select>`;
  if (!items) return null;
  return html`<div class="guide-box"><h4>Tie a root now</h4>
    ${items.length < 2 ? html`<p class="muted">You need two things to tie. Plant a note and add a task in the Garden chapter first.</p>` : html`
      <div class="guide-row">${select('First thing', a, setA, b)}<${Icon} name="link" size=${16} />${select('Second thing', b, setB, a)}
      <${Button} variant="primary" disabled=${!a || !b} onClick=${tie}>Tie them<//></div>`}
    ${tied && html`<p class="guide-ok" role="status">Tied: ${tied}. Open either one and look under “Roots”.</p>`}
  </div>`;
}

const POSTCARD = '/Documents/Postcard to later.txt';

/** A file that grows a ring every time a line is added: older versions stay readable. */
function Postcard({ ctx }) {
  const [line, setLine] = useState('');
  const [state, setState] = useState({ text: '', rings: [] });
  const [old, setOld] = useState(null);
  const load = async () => {
    const text = await ctx.fs.readText(POSTCARD).catch(() => '');
    const rings = text ? await ctx.fs.versions(POSTCARD).catch(() => []) : [];
    setState({ text, rings });
  };
  useEffect(() => { load(); return ctx.fs.subscribe(({ file }) => { if (file?.path === POSTCARD) load(); }); }, []);
  const add = async (e) => {
    e.preventDefault();
    if (!line.trim()) return;
    const stamp = `${fmt.iso()} ${fmt.time(Date.now())}`;
    const current = await ctx.fs.readText(POSTCARD).catch(() => '');
    await ctx.fs.write(POSTCARD, `${current}${stamp}  ${line.trim()}\n`, { snapshot: true }).catch((err) => ctx.toast(err.message));
    setLine('');
    setOld(null);
    await load();
    scan();
  };
  return html`<div class="guide-box"><h4>Grow a ring: a postcard to later</h4>
    <form class="guide-row" onSubmit=${add}><input class="input grow" aria-label="A line for your future self" placeholder="A line for your future self" maxlength="200" value=${line} onInput=${(e) => setLine(e.target.value)} />
      <${Button} variant="primary" type="submit" disabled=${!line.trim()}>Save the line<//></form>
    ${state.text && html`<pre class="guide-card">${state.text}</pre>
      <p class="muted small">${state.rings.length ? `${state.rings.length} older version${state.rings.length === 1 ? '' : 's'} kept. Read one:` : 'Add a second line: the version you have now will be kept as a ring.'}</p>
      <div class="guide-row">${state.rings.slice(0, 6).map((v, i) => html`<${Button} small key=${v.v} onClick=${async () => setOld(await ctx.fs.readVersion(POSTCARD, v.v))}>Ring ${state.rings.length - i}<//>`)}
        <${Button} small icon="folder-open" onClick=${() => ctx.openApp('files', { path: '/Documents', select: POSTCARD })}>Show in Files<//></div>
      ${old !== null && html`<pre class="guide-card old" aria-label="Older version">${old}</pre>`}`}
  </div>`;
}

const ACCENT_NAMES = { moss: '#8cc474', amber: '#edae49', berry: '#e07a9d', lake: '#6cbfdc', clay: '#e29066', violet: '#ab9ae8' };

function Looks({ ctx }) {
  const [, bump] = useState(0);
  useEffect(() => ctx.settings.subscribe(() => bump((n) => n + 1)), []);
  const set = (k, v) => ctx.settings.set(k, v).catch((e) => ctx.toast(e.message));
  const is = (k, fallback) => ctx.settings.get(k, fallback);
  const choice = (key, fallback, options) => html`<div class="guide-row">${options.map(([v, label]) => html`
    <${Button} small key=${v} active=${is(key, fallback) === v} aria-pressed=${is(key, fallback) === v} onClick=${() => set(key, v)}>${label}<//>`)}</div>`;
  return html`<div class="guide-box">
    <h4>Theme</h4>${choice('theme', 'dark', [['dark', 'Dusk (dark)'], ['light', 'Mist (light)'], ['auto', 'Follow the system']])}
    <h4>Accent</h4><div class="guide-row">${Object.entries(ACCENT_NAMES).map(([name, color]) => html`
      <button type="button" key=${name} class=${cls('guide-swatch', is('accent', 'moss') === name && 'active')} style=${`background:${color}`} title=${`Accent: ${name}`} aria-label=${`Accent: ${name}`} aria-pressed=${is('accent', 'moss') === name} onClick=${() => set('accent', name)}></button>`)}</div>
    <h4>Weather on the desktop</h4>${choice('wallpaper', 'forest', [['forest', 'Forest'], ['rain', 'Rain'], ['snow', 'Snow'], ['plain', 'Plain']])}
  </div>`;
}

function Guide({ ctx }) {
  const [page, setPage] = usePref(ctx, 'page', 'grove');
  const [, bump] = useState(0);
  const [picked, setPicked] = useState(null);
  const main = useRef();
  useEffect(() => {
    start();
    if (!ctx.prefs.get('opened')) ctx.prefs.set('opened', true);
    const off = subscribe(() => bump((n) => n + 1));
    scan();
    bump((n) => n + 1);
    const go = (a) => { if (a?.page && CHAPTERS.some((c) => c.id === a.page)) { setPage(a.page); ctx.remember({}); } };
    go(ctx.args);
    const offArgs = ctx.onArgs(go);
    return () => { off(); offArgs(); };
  }, []);
  useEffect(() => {
    if (main.current) main.current.scrollTop = 0;
    ctx.window.el.querySelector('.guide-link.active')?.scrollIntoView({ inline: 'nearest', block: 'nearest' });
  }, [page]);

  const list = available();
  const got = found();
  const done = list.filter((d) => got[d.id]).length;
  const apps = ctx.apps();
  const installed = (id) => apps.some((a) => a.id === id);
  const chapter = chapterFor(CHAPTERS.find((c) => c.id === page) || CHAPTERS[0]);

  const openApp = (id) => (installed(id) ? ctx.openApp(id) : ctx.toast('That app is not installed.'));
  const plant = async (kind) => {
    const note = kind === 'note';
    const title = await ctx.prompt(note ? 'What is your note called?' : 'What needs doing?', { title: note ? 'Plant a note' : 'Set a task', ok: note ? 'Plant it' : 'Add it' });
    if (!title?.trim()) return;
    try {
      const doc = note
        ? await ctx.db('notes').create({ title: title.trim(), body: '', pinned: false, trashed: false, trashedAt: null, history: [] })
        : await ctx.db('tasks').create({ title: title.trim(), notes: '', done: false, doneAt: null, due: fmt.iso(), time: '', priority: 0, list: '', tags: [], subtasks: [], repeat: null, order: Date.now() });
      const app = note ? 'notes' : 'tasks';
      ctx.toast(note ? 'A fern is growing in your garden.' : 'A mushroom is growing in your garden.', installed(app) ? { action: 'Open', onAction: () => ctx.openApp(app, { id: doc.id, collection: app }) } : {});
      scan();
    } catch (e) { ctx.toast(e.message); }
  };
  const act = (what) => {
    const [kind, value] = what.split(':');
    if (kind === 'app') return openApp(value);
    if (kind === 'page') return setPage(value);
    const here = () => Number(document.querySelector('.chrome .clearing.active')?.dataset.clearing || 1);
    return {
      plantNote: () => plant('note'),
      addTask: () => plant('task'),
      desktop: () => {
        press('KeyD', 'd', { alt: true });
        ctx.toast(isTouch() ? 'This is the home screen. Tap a plant, or bring your apps back.' : 'Windows tucked away. Click a plant, or bring them back.', { action: 'Bring back', onAction: () => press('KeyD', 'd', { alt: true }), duration: 9000 });
      },
      forage: () => ctx.emit('shell:palette'),
      clearing2: () => {
        const from = here();
        const to = from === 2 ? 1 : 2;
        press(`Digit${to}`, String(to), { alt: true, shift: true });
        press(`Digit${to}`, String(to), { alt: true });
        ctx.toast(`You and the guide are in Clearing ${to}.${isPhone() ? ' The layers button walks between clearings.' : ''}`, { action: 'Walk back', onAction: () => press(`Digit${from}`, String(from), { alt: true }) });
      },
      canopy: () => ctx.emit('shell:canopy'),
      snap: () => press('ArrowLeft', 'ArrowLeft', { alt: true }),
      maximize: () => press('ArrowUp', 'ArrowUp', { alt: true }),
      restore: () => press('ArrowDown', 'ArrowDown', { alt: true }),
      shortcuts: () => ctx.emit('shell:shortcuts'),
      launcher: () => ctx.emit('shell:launcher'),
      tour: () => ctx.emit('shell:tour'),
      lock: () => ctx.emit('shell:lock'),
    }[what]?.();
  };
  /** Opens Forage and types the example into it. */
  const forage = (text) => {
    ctx.emit('shell:palette');
    setTimeout(() => {
      const box = document.querySelector('.chrome .palette-input');
      if (!box) return;
      box.value = text;
      box.dispatchEvent(new Event('input', { bubbles: true }));
      box.focus();
    }, 60);
  };

  const button = (label, onClick, primary) => html`<${Button} variant=${primary ? 'primary' : undefined} onClick=${onClick}>${label}<//>`;
  const tries = {
    garden: () => [button('Plant a note', () => act('plantNote'), true), button('Set a task', () => act('addTask')), button('Show me the desktop', () => act('desktop'))],
    forage: () => [button('Open Forage', () => act('forage'), true), button('Try a sum: 17 * 23', () => forage('17 * 23')), button('Convert 5 km to miles', () => forage('5 km to mi')), button('Try a command', () => forage('new task water the ferns'))],
    clearings: () => [button('Carry this guide to another clearing', () => act('clearing2'), true), button('Open the Canopy view', () => act('canopy')), ...(isPhone() ? [] : [button('Snap this guide left', () => act('snap')), button('Maximize it', () => act('maximize')), button('Restore its size', () => act('restore'))])],
    roots: () => [installed('mycelium') && button('Open Mycelium', () => openApp('mycelium'), true), installed('notes') && button('Open Notes', () => openApp('notes'))],
    rings: () => [installed('rings') && button('Open Rings', () => openApp('rings'), true), installed('files') && button('Open Files', () => openApp('files'))],
    home: () => [button('Lock the screen', () => act('lock')), installed('settings') && button('All settings', () => openApp('settings'))],
    keys: () => [button(isTouch() ? 'Show every touch move' : 'Show every shortcut', () => act('shortcuts'), true), button('Replay the welcome tour', () => act('tour')), button('Show all apps', () => act('launcher'))],
  };

  /** A random thing still to find: opens its chapter and says what to do. */
  const wander = () => {
    const left = list.filter((d) => !got[d.id] && d.id !== picked);
    const d = left[Math.floor(Math.random() * left.length)] || list.find((x) => !got[x.id]);
    if (!d) return;
    setPicked(d.id);
    ctx.toast(howTo(d), { title: d.title, action: 'Try it', onAction: () => act(d.act), duration: 9000 });
  };
  const chapterFinds = (id) => list.filter((d) => d.chapter === id);
  const next = () => {
    const out = [];
    for (const d of list) if (!got[d.id] && !out.some((x) => x.chapter === d.chapter)) out.push(d);
    return out.slice(0, 3);
  };

  let body;
  if (chapter.id === 'grove') {
    const one = list.find((d) => d.id === picked);
    body = html`<h2>Your grove</h2>
      <p class="guide-intro">${done === 0 ? 'The soil is bare. Everything you try for the first time grows something here.'
        : done === list.length ? 'You have found everything. The forest is yours.'
          : `${rankOf(done / list.length)}: ${done} of ${list.length} discovered. The shadows show what has not grown yet; ${chapter.tap ? 'tap' : 'click'} one to learn how.`}</p>
      <${Grove} list=${list} got=${got} picked=${picked} onPick=${setPicked} />
      ${one && html`<${Finds} list=${[one]} got=${got} onTry=${act} />`}
      <${Finds} list=${next()} got=${got} onTry=${act} heading=${done < list.length ? 'Where to wander next' : ''} />
      ${done < list.length && html`<div class="guide-row guide-tries"><${Button} icon="compass" onClick=${wander}>Surprise me<//><span class="muted small">Picks something you have not tried and shows you how.</span></div>`}`;
  } else if (chapter.id === 'all') {
    body = html`<h2>All discoveries</h2><p class="guide-intro">${done} of ${list.length} found. They tick off by themselves.</p>
      ${CHAPTERS.map(chapterFor).filter((c) => chapterFinds(c.id).length).map((c) => html`<${Finds} key=${c.id} list=${chapterFinds(c.id)} got=${got} onTry=${act} heading=${c.title} />`)}`;
  } else {
    body = html`<h2>${chapter.title}</h2>
      <${Scene} pieces=${chapter.art} />
      <p class="guide-intro">${chapter.intro}${chapter.id === 'rings' && installed('rings') ? ' Rings keeps a timeline of what you did.' : ''}</p>
      ${chapter.text.map((t) => html`<p key=${t}>${t}</p>`)}
      ${chapter.id === 'roots' && installed('mycelium') && html`<p>Mycelium draws the whole network, so you can see what belongs together.</p>`}
      ${tries[chapter.id] && html`<div class="guide-row guide-tries" aria-label="Try it">${tries[chapter.id]()}</div>`}
      ${chapter.id === 'roots' && html`<${TieRoot} ctx=${ctx} />`}
      ${chapter.id === 'rings' && html`<${Postcard} ctx=${ctx} />`}
      ${chapter.id === 'home' && html`<${Looks} ctx=${ctx} />`}
      ${chapter.id === 'apps' && html`<div class="guide-apps">${apps.filter((a) => a.id !== 'guide' && !a.hidden).map((a) => html`
        <button type="button" key=${a.id} class="guide-app" onClick=${() => openApp(a.id)} aria-label=${`Open ${a.name}`}>
          <img src=${`/apps/${a.id}/${a.icon || 'icon.svg'}`} alt="" width="34" height="34" />
          <span><strong>${a.name}</strong><span class="muted small">${a.description}</span></span></button>`)}</div>`}
      ${chapter.id === 'keys' && html`<table class="guide-keys"><tbody>${(isTouch() ? moves() : KEYS).map(([k, what]) => html`<tr key=${k}><th><kbd>${k}</kbd></th><td>${what}</td></tr>`)}</tbody></table>`}
      <${Finds} list=${chapterFinds(chapter.id)} got=${got} onTry=${act} heading="Discoveries here" />`;
  }

  const index = CHAPTERS.findIndex((c) => c.id === chapter.id);
  return html`<div class="app guide-app-root">
    <nav class="guide-nav" aria-label="Chapters">
      <div class="guide-progress"><${Ring} done=${done} total=${list.length} /><strong>${rankOf(list.length ? done / list.length : 0)}</strong></div>
      ${CHAPTERS.map(chapterFor).map((c) => {
        const finds = chapterFinds(c.id);
        const n = finds.filter((d) => got[d.id]).length;
        return html`<button type="button" key=${c.id} class=${cls('guide-link', chapter.id === c.id && 'active')} aria-current=${chapter.id === c.id ? 'page' : undefined} onClick=${() => setPage(c.id)}>
          <${Icon} name=${c.icon} size=${15} /><span class="grow">${c.title}</span>${finds.length > 0 && html`<span class=${cls('guide-count', n === finds.length && 'full')}>${n}/${finds.length}</span>`}</button>`;
      })}
    </nav>
    <main class="guide-main" ref=${main}>
      <article>${body}
        <footer class="guide-row guide-turn">
          ${index > 0 && html`<${Button} icon="arrow-left" onClick=${() => setPage(CHAPTERS[index - 1].id)}>${chapterFor(CHAPTERS[index - 1]).title}<//>`}
          <span class="spacer"></span>
          ${index < CHAPTERS.length - 1 && html`<${Button} onClick=${() => setPage(CHAPTERS[index + 1].id)}>Next: ${chapterFor(CHAPTERS[index + 1]).title}<//>`}
        </footer>
      </article>
    </main>
  </div>`;
}
