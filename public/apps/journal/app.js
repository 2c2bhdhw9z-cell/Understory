// Journal: one entry a day with mood and tags, a month heatmap, streaks, a mood chart and optional encryption.
import {
  html, render, useState, useEffect, useRef, useMemo, useCollection, usePref, useAutosave, SaveState,
  Button, IconButton, Icon, SearchBox, Segmented, EmptyState, cls, fmt, downloadBlob,
} from '@os/ui';
import * as vault from './crypto.js';
import { isPhone } from '/core/device.js';
import {
  MOODS, moodOf, promptFor, parseDate, isDate, addDays, addMonths, longDate, shortDate, words, isEmpty, streaks, toMarkdown,
} from './model.js';

const IDLE_MS = 10 * 60_000;
const EMPTY = { body: '', mood: null, tags: [] };
const pick = (d) => ({ body: d.body || '', mood: d.mood || null, tags: d.tags || [] });
const same = (a, b) => a.body === b.body && a.mood === b.mood && a.tags.join('\n') === b.tags.join('\n');

function useWidth(ref) {
  const [w, setW] = useState(1000);
  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setW(e.contentRect.width));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return w;
}

/** `run(passphrase, current)` does the work and throws if it cannot; `change` asks for the current one too. */
function PassphraseForm({ close, run, change }) {
  const [current, setCurrent] = useState('');
  const [busy, setBusy] = useState(false);
  const [a, setA] = useState('');
  const [b, setB] = useState('');
  const [sure, setSure] = useState(false);
  const [error, setError] = useState('');
  const first = useRef();
  useEffect(() => first.current.focus(), []);
  const submit = async (e) => {
    e.preventDefault();
    if (busy) return;
    if (change && !current) return setError('Type your current passphrase.');
    if (a.length < 8) return setError('Use at least 8 characters. A few unrelated words work well.');
    if (a !== b) return setError('The two passphrases are different.');
    if (!sure) return setError('Tick the box to confirm you understand.');
    setBusy(true);
    try { await run(a, current); close(true); } catch (err) { setError(err.message); setBusy(false); }
  };
  return html`<form class="journal-pass" onSubmit=${submit}>
    <h3>${change ? 'Change your passphrase' : 'Lock your journal with a passphrase'}</h3>
    ${!change && html`<p>Entry text, mood and tags are encrypted in this browser before they are saved. The server only stores ciphertext. The dates you wrote on stay visible, and copies you exported earlier stay readable.</p>`}
    <p class="journal-warn"><${Icon} name="alert-triangle" size=${18} /><span><strong>A lost passphrase cannot be recovered.</strong> There is no reset. Without it, your entries are gone for good.</span></p>
    ${change && html`<label>Current passphrase<input ref=${first} class="input" type="password" autocomplete="current-password" value=${current} onInput=${(e) => { setCurrent(e.target.value); setError(''); }} /></label>`}
    <label>Passphrase<input ref=${change ? undefined : first} class="input" type="password" autocomplete="new-password" value=${a} onInput=${(e) => { setA(e.target.value); setError(''); }} /></label>
    <label>Repeat passphrase<input class="input" type="password" autocomplete="new-password" value=${b} onInput=${(e) => { setB(e.target.value); setError(''); }} /></label>
    <label class="journal-check"><input type="checkbox" checked=${sure} onChange=${(e) => { setSure(e.target.checked); setError(''); }} /> I understand that nobody can recover a lost passphrase</label>
    ${error && html`<p class="journal-error" role="alert">${error}</p>`}
    <div class="actions"><button type="button" class="btn" onClick=${() => close(null)}>Cancel</button><button class="btn btn-primary" disabled=${busy}>${busy ? 'Working…' : change ? 'Change passphrase' : 'Encrypt journal'}</button></div>
  </form>`;
}

function Unlock({ onUnlock }) {
  const [pass, setPass] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const input = useRef();
  useEffect(() => { if (!isPhone()) input.current.focus(); }, []); // a phone's keyboard waits to be asked
  const submit = async (e) => {
    e.preventDefault();
    if (!pass || busy) return;
    setBusy(true);
    setError('');
    try { await onUnlock(pass); } catch (err) { setError(err.message); setBusy(false); input.current?.select(); }
  };
  return html`<form class="journal-locked" onSubmit=${submit}>
    <${Icon} name="lock" size=${40} />
    <h2>Your journal is locked</h2>
    <p class="muted">Entries are encrypted. Type your passphrase to read and write.</p>
    <input ref=${input} class="input" type="password" aria-label="Passphrase" placeholder="Passphrase" autocomplete="current-password" value=${pass} onInput=${(e) => setPass(e.target.value)} />
    <button class="btn btn-primary" disabled=${!pass || busy}>${busy ? 'Unlocking…' : 'Unlock'}</button>
    ${error && html`<p class="journal-error" role="alert">${error}</p>`}
    <p class="muted small">A lost passphrase cannot be recovered or reset.</p>
  </form>`;
}

function Heatmap({ month, setMonth, date, today, info, onPick }) {
  const first = parseDate(month.slice(0, 8) + '01');
  const lead = (first.getDay() + 6) % 7; // Monday first
  const days = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  const cells = [...Array(lead).fill(null), ...Array.from({ length: days }, (_, i) => month.slice(0, 8) + String(i + 1).padStart(2, '0'))];
  return html`<div class="journal-heat">
    <div class="journal-heathead">
      <${IconButton} icon="chevron-left" title="Previous month" onClick=${() => setMonth(addMonths(month, -1))} />
      <strong>${first.toLocaleDateString([], { month: 'long', year: 'numeric' })}</strong>
      <${IconButton} icon="chevron-right" title="Next month" disabled=${month.slice(0, 7) >= today.slice(0, 7)} onClick=${() => setMonth(addMonths(month, 1))} />
    </div>
    <div class="journal-grid" role="grid" aria-label="Month heatmap">
      ${['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => html`<span class="journal-dow" key=${'h' + i}>${d}</span>`)}
      ${cells.map((d, i) => {
        if (!d) return html`<span key=${'e' + i}></span>`;
        const has = info.get(d);
        const mood = has && moodOf(has.mood);
        return html`<button type="button" key=${d} data-date=${d} disabled=${d > today}
          class=${cls('journal-day', has && 'written', d === today && 'today', d === date && 'selected')}
          style=${mood ? `background:${mood.color};color:#16201a` : ''}
          title=${`${longDate(d)}${has ? (mood ? ` · ${mood.name}` : ' · written') : ''}`} aria-label=${`${longDate(d)}${has ? (mood ? `, ${mood.name}` : ', written') : ''}`}
          onClick=${() => onPick(d)}>${Number(d.slice(8))}</button>`;
      })}
    </div>
  </div>`;
}

/** A year of days as leaves: 53 weeks, Monday at the top. */
function Year({ entries, today, onPick }) {
  const byDate = new Map(entries.map((e) => [e.date, e]));
  const monday = addDays(today, -((parseDate(today).getDay() + 6) % 7));
  const start = addDays(monday, -52 * 7);
  const days = [];
  for (let d = start; d <= today; d = addDays(d, 1)) days.push(d);
  const shown = entries.filter((e) => e.date >= start && e.date <= today);
  const written = shown.length;
  const total = shown.reduce((n, e) => n + words(e.body), 0);
  const scroller = useRef();
  useEffect(() => { if (isPhone()) scroller.current.scrollLeft = scroller.current.scrollWidth; }, []);
  return html`<h3>The last year</h3>
    <div ref=${scroller} class="journal-year" role="group" aria-label=${`${written} days written in the last year`}>
      ${days.map((d) => {
        const e = byDate.get(d);
        const mood = e && moodOf(e.mood);
        return html`<button type="button" key=${d} data-day=${d} class=${cls('journal-leaf', e && 'written')} style=${mood ? `background:${mood.color}` : ''}
          tabindex=${e ? 0 : -1} title=${`${shortDate(d)}${mood ? ` · ${mood.name}` : ''}${e ? ` · ${words(e.body)} ${words(e.body) === 1 ? 'word' : 'words'}` : ''}`} aria-label=${shortDate(d)} onClick=${() => onPick(d)}></button>`;
      })}
    </div>
    <p class="muted">${written} ${written === 1 ? 'day' : 'days'} written in the last year · ${total} words in all · ${written ? Math.round(total / written) : 0} words per entry.</p>`;
}

function MoodChart({ entries, today, onPick }) {
  const [span, setSpan] = useState(30);
  const from = addDays(today, -(span - 1));
  const byDate = new Map(entries.map((e) => [e.date, e]));
  const points = [];
  for (let i = 0; i < span; i++) {
    const d = addDays(from, i);
    const m = byDate.get(d)?.mood;
    if (m) points.push({ i, d, m });
  }
  const W = isPhone() ? 360 : 640; // drawn near its real size, so the labels stay readable
  const H = isPhone() ? 240 : 220;
  const x = (i) => 64 + (i * (W - 76)) / (span - 1);
  const y = (m) => 16 + ((5 - m) * (H - 46)) / 4;
  const counts = MOODS.map((mo) => points.filter((p) => p.m === mo.v).length);
  const max = Math.max(1, ...counts);
  const avg = points.length ? points.reduce((s, p) => s + p.m, 0) / points.length : 0;
  const tags = new Map();
  for (const e of entries) for (const t of e.tags || []) tags.set(t, (tags.get(t) || 0) + 1);
  return html`<div class="journal-insights">
    <div class="row"><h3 class="grow">Mood over the last ${span} days</h3>
      <${Segmented} options=${[{ value: 30, label: '30 days' }, { value: 90, label: '90 days' }, { value: 365, label: 'Year' }]} value=${span} onChange=${setSpan} /></div>
    ${points.length === 0 ? html`<${EmptyState} icon="line-chart" title="No moods yet" hint="Pick a mood on any entry and it appears here." />` : html`
      <svg class="journal-chart" viewBox=${`0 0 ${W} ${H}`} role="img" aria-label=${`Mood chart: ${points.length} days with a mood, average ${avg.toFixed(1)} of 5`}>
        ${MOODS.map((mo) => html`<g key=${mo.v}><line x1="60" x2=${W - 8} y1=${y(mo.v)} y2=${y(mo.v)} class="journal-gridline" /><text x="54" y=${y(mo.v) + 4} text-anchor="end">${mo.name}</text></g>`)}
        ${points.slice(1).map((p, i) => (p.i - points[i].i <= 3 ? html`<line key=${p.d} class="journal-line" x1=${x(points[i].i)} y1=${y(points[i].m)} x2=${x(p.i)} y2=${y(p.m)} />` : null))}
        ${points.map((p) => html`<circle key=${p.d} cx=${x(p.i)} cy=${y(p.m)} r=${span > 100 ? 2.8 : 5} fill=${moodOf(p.m).color}><title>${`${shortDate(p.d)}: ${moodOf(p.m).name}`}</title></circle>`)}
        <text x="64" y=${H - 6}>${shortDate(from)}</text><text x=${W - 8} y=${H - 6} text-anchor="end">Today</text>
      </svg>
      <p class="muted">Average ${avg.toFixed(1)} of 5 across ${points.length} ${points.length === 1 ? 'day' : 'days'}.</p>
      <div class="journal-dist">${MOODS.map((mo, i) => html`<div class="journal-distrow" key=${mo.v}><span>${mo.name}</span>
        <div class="journal-bar"><i style=${`width:${(counts[i] / max) * 100}%;background:${mo.color}`}></i></div><b>${counts[i]}</b></div>`)}</div>`}
    <${Year} entries=${entries} today=${today} onPick=${onPick} />
    ${tags.size > 0 && html`<h3>Tags</h3><div class="row wrap">${[...tags].sort((a, b) => b[1] - a[1]).slice(0, 20).map(([t, n]) => html`<span class="chip" key=${t}>#${t} · ${n}</span>`)}</div>`}
  </div>`;
}

function TagEditor({ tags, all, onChange, onFind }) {
  const [text, setText] = useState('');
  const add = () => {
    const t = text.replace(/[#,]/g, '').trim().toLowerCase().slice(0, 30);
    setText('');
    if (t && !tags.includes(t)) onChange([...tags, t]);
  };
  return html`<div class="journal-tags">
    <${Icon} name="tag" size=${14} />
    ${tags.map((t) => html`<span class="chip" key=${t}><button type="button" class="journal-tagname" title=${`Find entries tagged ${t}`} onClick=${() => onFind('#' + t)}>#${t}</button>
      <button type="button" class="journal-tagx" aria-label=${`Remove tag ${t}`} title=${`Remove tag ${t}`} onClick=${() => onChange(tags.filter((x) => x !== t))}><${Icon} name="x" size=${11} /></button></span>`)}
    <input class="journal-taginput" list="journal-taglist" aria-label="Add tag" placeholder=${isPhone() ? 'Add tag' : 'Add tag, press Enter'} enterkeyhint="done" value=${text}
      onInput=${(e) => setText(e.target.value)} onBlur=${add}
      onKeyDown=${(e) => {
        if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); add(); }
        else if (e.key === 'Backspace' && !text && tags.length) onChange(tags.slice(0, -1));
      }} />
    <datalist id="journal-taglist">${all.filter((t) => !tags.includes(t)).map((t) => html`<option key=${t} value=${t} />`)}</datalist>
  </div>`;
}

function Journal({ ctx }) {
  const [docs, col] = useCollection(ctx, 'journal');
  const [locks, lockCol] = useCollection(ctx, 'journal_lock');
  const lock = locks?.find((d) => d.id === 'main') || null;
  const [key, setKey] = useState(null);
  const [plain, setPlain] = useState(new Map()); // ciphertext -> decrypted content
  const [today, setToday] = useState(fmt.iso());
  const argDate = (a) => (isDate(a?.date) ? a.date : isDate(a?.id) ? a.id : null);
  const [date, setDateRaw] = useState(() => argDate(ctx.args) || fmt.iso());
  const [month, setMonth] = useState(date);
  const [draft, setDraft] = useState(null);
  const [view, setView] = useState('write');
  const [query, setQuery] = useState('');
  const [drawer, setDrawer] = useState(false);
  const [promptShift, setPromptShift] = useState(0);
  const [promptsOff, setPromptsOff] = usePref(ctx, 'promptsOff', false);
  const root = useRef();
  const text = useRef();
  const narrow = useWidth(root) < 700 || isPhone(); // on a phone, even on its side, the calendar is a drawer
  const latest = useRef(new Map()); // date -> number of the newest edit
  const stored = useRef(new Map()); // date -> number of the newest saved edit
  const chain = useRef(Promise.resolve()); // encryptions in order
  const migrating = useRef(false);
  const unsent = useRef(new Map()); // date -> the write not yet accepted by the server
  const saver = useAutosave(ctx, () => {}, 500);

  const encrypted = !!lock;
  const locked = encrypted && !key;
  const ready = docs !== null && locks !== null;

  // Sealed text with no lock record cannot be opened by anyone.
  const contentOf = (d) => (d.enc ? plain.get(d.enc.data) || (lock ? undefined : { ...EMPTY, error: true }) : pick(d));
  const byDate = useMemo(() => {
    const m = new Map();
    for (const d of docs || []) if (isDate(d.date) && !m.has(d.date)) m.set(d.date, d);
    return m;
  }, [docs]);
  /** Readable entries, newest first. */
  const entries = useMemo(() => {
    if (locked) return [];
    return [...byDate.values()].map((d) => ({ id: d.id, date: d.date, ...contentOf(d) }))
      .filter((e) => e.body !== undefined && !isEmpty(e)).sort((a, b) => (a.date < b.date ? 1 : -1));
  }, [byDate, plain, locked]);
  /** What the calendar may show: dates always, moods only when readable. */
  const info = useMemo(() => {
    const m = new Map();
    for (const d of byDate.values()) {
      const c = locked ? (d.enc ? {} : pick(d)) : contentOf(d);
      if (d.enc ? !c || !isEmpty(c) || locked : !isEmpty(c)) m.set(d.date, { mood: locked ? null : c?.mood });
    }
    return m;
  }, [byDate, plain, locked]);
  const streak = streaks([...info.keys()].filter((d) => d <= today), today);
  const allTags = [...new Set(entries.flatMap((e) => e.tags))].sort();

  useEffect(() => { const t = setInterval(() => setToday(fmt.iso()), 30_000); return () => clearInterval(t); }, []);

  // ------------------------------------------------------------ decrypting and the draft
  useEffect(() => {
    if (!key || !docs) return;
    const missing = docs.filter((d) => d.enc && !plain.has(d.enc.data));
    if (!missing.length) return;
    let alive = true;
    Promise.all(missing.map(async (d) => {
      try { return [d.enc.data, pick(await vault.unseal(key, d.enc))]; } catch { return [d.enc.data, { error: true }]; }
    })).then((pairs) => alive && setPlain((m) => new Map([...m, ...pairs])));
    return () => { alive = false; };
  }, [key, docs]);

  const dirtyDate = (d) => (latest.current.get(d) || 0) > (stored.current.get(d) || 0);
  const current = byDate.get(date);
  const currentContent = !current ? EMPTY : locked ? null : contentOf(current);
  useEffect(() => {
    if (!ready || locked) { setDraft(null); return; }
    if (!currentContent) return; // still decrypting
    setDraft((d) => {
      if (d && d.date === date && (dirtyDate(date) || (!currentContent.error && same(d, currentContent)))) return d;
      return { date, ...EMPTY, ...currentContent };
    });
  }, [date, ready, locked, currentContent && JSON.stringify(currentContent)]);

  // ------------------------------------------------------------ saving
  const persist = (value) => {
    const d = value.date;
    const n = (latest.current.get(d) || 0) + 1;
    latest.current.set(d, n);
    const id = byDate.get(d)?.id || d;
    const extra = byDate.get(d) || {};
    const content = { body: value.body, mood: value.mood, tags: value.tags };
    const save = async (doc) => {
      const job = { id, doc };
      unsent.current.set(d, job);
      await col.put(id, doc);
      stored.current.set(d, n);
      if (unsent.current.get(d) === job) unsent.current.delete(d);
    };
    save.key = d;
    const { enc, ...rest } = extra;
    if (encrypted && !lock.off) {
      chain.current = chain.current.then(async () => {
        const box = await vault.seal(key, content);
        setPlain((m) => new Map(m).set(box.data, content));
        if (latest.current.get(d) === n) saver.queue({ ...rest, date: d, body: '', mood: null, tags: [], enc: box }, save);
      }).catch((e) => ctx.toast('Could not encrypt: ' + e.message));
    } else {
      saver.queue({ ...rest, date: d, ...content }, save);
    }
  };
  const edit = (patch) => {
    if (!draft) return;
    const next = { ...draft, ...patch };
    delete next.error;
    setDraft(next);
    persist(next);
  };
  const flush = async () => { await chain.current; await saver.flush(); };
  // The screen may lock while a save is still on its way; it is sent again once the screen is unlocked.
  useEffect(() => ctx.on('unlocked', async () => {
    for (const [d, job] of [...unsent.current]) {
      try {
        await col.put(job.id, job.doc);
        if (unsent.current.get(d) === job) unsent.current.delete(d);
        stored.current.set(d, latest.current.get(d) || 0);
      } catch (e) { ctx.toast('Could not save: ' + e.message); }
    }
  }), []);

  const go = (d) => {
    if (d > today) return;
    setView('write');
    setDrawer(false);
    setPromptShift(0);
    setMonth(d);
    if (d === date) return;
    // An entry that was emptied out is not an entry.
    const old = byDate.get(date);
    if (draft && draft.date === date && old && isEmpty(draft) && !draft.error) {
      const removeIt = async () => { await flush(); await col.remove(old.id).catch(() => {}); };
      removeIt();
    } else flush();
    setDateRaw(d);
    ctx.remember({ date: d });
  };
  useEffect(() => ctx.onArgs((a) => {
    const d = argDate(a) || docs?.find((x) => x.id === a?.id)?.date;
    if (d) go(d);
  }), [docs, date, draft]);

  // ------------------------------------------------------------ encryption
  // Keeps every entry in the form the lock asks for, so an interrupted change finishes on the next unlock.
  useEffect(() => {
    if (!key || !lock || !docs || migrating.current) return;
    const todo = docs.filter((d) => (lock.off ? d.enc : !d.enc) && !dirtyDate(d.date));
    if (!todo.length && !lock.off) return;
    migrating.current = true;
    (async () => {
      try {
        for (const d of todo) {
          const { id, createdAt, updatedAt, enc, ...rest } = d;
          if (lock.off) {
            const c = await vault.unseal(key, enc);
            await col.put(id, { ...rest, ...pick(c) });
          } else {
            const c = pick(d);
            const box = await vault.seal(key, c);
            setPlain((m) => new Map(m).set(box.data, c));
            await col.put(id, { ...rest, body: '', mood: null, tags: [], enc: box });
          }
        }
        if (lock.off && !(await col.list()).some((d) => d.enc)) {
          await lockCol.remove('main').catch((e) => { if (e.status !== 404) throw e; }); // another tab may have finished first
          setKey(null);
          ctx.toast('Encryption is off. Entries are stored as readable text again.');
        }
      } catch (e) {
        ctx.toast('Could not finish: ' + e.message);
      }
      migrating.current = false;
    })();
  }, [key, lock?.off, docs]);

  const forget = async () => {
    await flush();
    setKey(null);
    setPlain(new Map());
    setDraft(null);
    setQuery('');
    latest.current.clear();
    stored.current.clear();
  };
  const unlock = async (pass) => {
    try { setKey(await vault.openLock(pass, lock)); } catch { throw new Error('That passphrase does not open this journal.'); }
  };
  const enable = async () => {
    if (!vault.available) return ctx.alert('This browser only offers encryption on a secure (https or localhost) address.');
    const run = async (pass) => {
      await flush();
      const made = await vault.createLock(pass);
      setKey(made.key);
      await lockCol.put('main', made.record);
    };
    if (await ctx.modal(({ close }) => html`<${PassphraseForm} close=${close} run=${run} />`)) ctx.toast('Journal encrypted. It locks when you close it.');
  };
  const changePassphrase = async () => {
    const run = async (next, current) => {
      let record;
      try { record = await vault.changeLock(current, next, lock); } catch { throw new Error('The current passphrase is not right.'); }
      await lockCol.put('main', record);
    };
    if (await ctx.modal(({ close }) => html`<${PassphraseForm} close=${close} run=${run} change />`)) ctx.toast('Passphrase changed.');
  };
  const disable = async () => {
    if (!(await ctx.confirm('Entries will be decrypted and stored as readable text on the server, and Ctrl+K search will find them again.', { title: 'Turn off encryption?', ok: 'Turn off', danger: true }))) return;
    await flush();
    const { id, createdAt, updatedAt, ...record } = lock;
    await lockCol.put('main', { ...record, off: true });
  };

  // Locking the screen locks the journal too.
  useEffect(() => {
    if (!key) return;
    const mo = new MutationObserver(() => { if (document.body.classList.contains('locked')) forget(); });
    mo.observe(document.body, { attributes: true, attributeFilter: ['class'] });
    return () => mo.disconnect();
  }, [key]);

  // Lock after ten quiet minutes.
  useEffect(() => {
    if (!key) return;
    let t;
    const arm = () => { clearTimeout(t); t = setTimeout(() => { forget(); ctx.toast('Journal locked after 10 quiet minutes.'); }, IDLE_MS); };
    const el = ctx.window.el;
    const events = ['keydown', 'pointerdown', 'wheel'];
    events.forEach((e) => el.addEventListener(e, arm, true));
    arm();
    return () => { clearTimeout(t); events.forEach((e) => el.removeEventListener(e, arm, true)); };
  }, [key]);

  // ------------------------------------------------------------ entry actions
  const remove = async () => {
    const doc = byDate.get(date);
    if (!doc) return;
    await flush();
    const copy = (await col.get(doc.id));
    await col.remove(doc.id);
    unsent.current.delete(date);
    latest.current.delete(date);
    stored.current.delete(date);
    setDraft({ date, ...EMPTY });
    ctx.toast('Entry deleted.', { action: 'Undo', onAction: async () => { const { createdAt, updatedAt, ...d } = copy; await col.create(d).catch((e) => ctx.toast(e.message)); } });
  };
  const exportItems = () => {
    const oldest = [...entries].reverse();
    const md = () => toMarkdown(oldest);
    const json = () => JSON.stringify(oldest.map(({ date: d, body, mood, tags }) => ({ date: d, body, mood, tags })), null, 2);
    const warn = async () => !encrypted || ctx.confirm('The exported file is not encrypted. Anyone who has it can read your entries.', { title: 'Export readable text?', ok: 'Export' });
    return [
      { label: 'Download Markdown', icon: 'download', onClick: async () => { if (await warn()) downloadBlob(`journal-${today}.md`, md(), 'text/markdown'); } },
      { label: 'Download JSON', icon: 'download', onClick: async () => { if (await warn()) downloadBlob(`journal-${today}.json`, json(), 'application/json'); } },
      { label: 'Save Markdown to Files…', icon: 'save', onClick: async () => {
        if (!(await warn())) return;
        const path = await ctx.saveFile({ defaultName: `journal-${today}.md`, extensions: ['.md'] });
        if (path) { await ctx.fs.write(path, md()); ctx.toast(`Saved to ${path}`); }
      } },
    ];
  };
  const nothing = () => ctx.toast('There is nothing to export yet.');
  const exportMenu = (ev) => (entries.length ? ctx.contextMenu(ev, exportItems()) : nothing());
  const reminder = async () => {
    const list = await ctx.reminders.list().catch(() => []);
    const on = list.some((r) => r.id === 'journal-daily');
    const value = await ctx.prompt(on ? 'Daily reminder time (leave empty to turn it off)' : 'Remind me to write every day at', { title: 'Daily reminder', value: ctx.prefs.get('remindAt', '20:00'), ok: 'Save', allowEmpty: true });
    if (value === null) return;
    if (!value.trim()) { await ctx.reminders.remove('journal-daily').catch(() => {}); return ctx.toast('Daily reminder off.'); }
    const m = value.trim().match(/^([01]?\d|2[0-3]):([0-5]\d)$/);
    if (!m) return ctx.toast('Use a time like 20:30.');
    const at = new Date();
    at.setHours(Number(m[1]), Number(m[2]), 0, 0);
    if (at.getTime() <= Date.now()) at.setDate(at.getDate() + 1);
    await ctx.reminders.set('journal-daily', { at: at.getTime(), title: 'A few lines for today?', body: 'Your journal is waiting.', repeat: 'daily' });
    ctx.prefs.set('remindAt', value.trim());
    ctx.toast(`Reminder set for ${value.trim()} every day.`);
  };
  /** The toolbar buttons that do not fit across a phone. */
  const moreMenu = (ev) => ctx.contextMenu(ev, [
    { label: 'Daily reminder…', icon: 'bell', onClick: reminder },
    ...(locked ? [] : entries.length ? exportItems() : [{ label: 'Export journal', icon: 'download', onClick: nothing }]),
    'separator',
    ...(!encrypted ? [{ label: 'Encrypt…', icon: 'shield', onClick: enable }] : locked ? [] : [
      { label: 'Lock', icon: 'lock', onClick: forget },
      { label: 'Change passphrase', icon: 'key-round', onClick: changePassphrase },
      { label: 'Turn off encryption', icon: 'unlock', onClick: disable },
    ]),
  ]);
  const usePrompt = () => {
    const line = `> ${promptFor(date, promptShift)}\n\n`;
    edit({ body: draft.body.trim() ? `${draft.body.replace(/\n+$/, '')}\n\n${line}` : line });
    requestAnimationFrame(() => { const t = text.current; t.focus(); t.setSelectionRange(t.value.length, t.value.length); });
  };
  useEffect(() => { ctx.shortcut('ctrl+s', () => { flush(); }); }, []);
  useEffect(() => { ctx.setTitle(longDate(date)); }, [date]);

  // ------------------------------------------------------------ view
  const needle = query.trim().toLowerCase();
  const found = !needle ? entries : entries.filter((e) => (needle.startsWith('#')
    ? e.tags.some((t) => t.startsWith(needle.slice(1)))
    : `${e.body}\n${e.tags.join(' ')}\n${e.date} ${longDate(e.date)}`.toLowerCase().includes(needle)));
  const snippet = (e) => {
    const flat = e.body.replace(/^>.*$/gm, '').replace(/\s+/g, ' ').trim() || e.body.replace(/\s+/g, ' ').trim();
    const at = needle && !needle.startsWith('#') ? flat.toLowerCase().indexOf(needle) : -1;
    return flat.slice(Math.max(0, at - 24), Math.max(0, at - 24) + 90) || e.tags.map((t) => '#' + t).join(' ') || moodOf(e.mood)?.name || '';
  };
  const monthDay = date.slice(5);
  const memories = [
    ['A week ago', addDays(date, -7)], ['A month ago', addMonths(date, -1)],
    ...entries.filter((e) => e.date.slice(5) === monthDay && e.date < date).map((e) => {
      const n = Number(date.slice(0, 4)) - Number(e.date.slice(0, 4));
      return [n === 1 ? 'A year ago' : `${n} years ago`, e.date];
    }),
  ].map(([label, d]) => ({ label, e: entries.find((x) => x.date === d) })).filter((m) => m.e);

  if (!ready) return html`<div class="app journal" ref=${root}><div class="app-loading muted pad">Opening your journal…</div></div>`;

  return html`<div class=${cls('app journal', narrow && 'narrow')} ref=${root}>
    <div class="toolbar">
      ${narrow && html`<${IconButton} icon="panel-left" title="Calendar and entries" active=${drawer} onClick=${() => setDrawer(!drawer)} />`}
      <${IconButton} icon="chevron-left" title="Previous day" onClick=${() => go(addDays(date, -1))} />
      <${IconButton} icon="chevron-right" title="Next day" disabled=${date >= today} onClick=${() => go(addDays(date, 1))} />
      <${Button} small onClick=${() => go(today)}>Today</${Button}>
      <div class="spacer"></div>
      ${!isPhone() && html`<${IconButton} icon="bell" title="Daily writing reminder" onClick=${reminder} />`}
      <${Segmented} options=${[{ value: 'write', label: 'Write', icon: 'notebook-pen' }, { value: 'moods', label: 'Moods', icon: 'line-chart' }]} value=${view} onChange=${setView} />
      ${isPhone() ? html`<${IconButton} icon="more-horizontal" title="More: reminder, export, encryption" onClick=${moreMenu} />` : html`
        ${!locked && html`<${IconButton} icon="download" title="Export journal" onClick=${exportMenu} />`}
        ${!encrypted && (narrow ? html`<${IconButton} icon="shield" title="Encrypt…" onClick=${enable} />` : html`<${Button} small icon="shield" onClick=${enable}>Encrypt…</${Button}>`)}
        ${encrypted && !locked && html`<${Button} small icon="lock" onClick=${forget}>Lock</${Button}><${IconButton} icon="key-round" title="Change passphrase" onClick=${changePassphrase} /><${IconButton} icon="unlock" title="Turn off encryption" onClick=${disable} />`}`}
    </div>
    <div class="app-row">
      ${narrow && drawer && html`<div class="journal-shade" onClick=${() => setDrawer(false)}></div>`}
      ${(!narrow || drawer) && html`<aside class="journal-side">
        <div class="journal-streak">
          <${Icon} name="flame" size=${22} />
          <div><strong>${streak.current}-day streak</strong><span class="muted small">Longest ${streak.longest} · ${info.size} ${info.size === 1 ? 'entry' : 'entries'}${streak.current && !streak.today ? ' · write today to keep it' : ''}</span></div>
        </div>
        <${Heatmap} month=${month} setMonth=${setMonth} date=${date} today=${today} info=${info} onPick=${go} />
        ${locked ? html`<p class="muted small pad">Unlock to search and list your entries.</p>` : html`
          <${SearchBox} value=${query} onInput=${setQuery} placeholder="Search entries or #tag" />
          <div class="journal-list" aria-label="Entries">
            ${found.slice(0, 200).map((e) => html`<button type="button" key=${e.date} class=${cls('journal-item', e.date === date && 'active')} onClick=${() => go(e.date)}>
              <span class="journal-dot" style=${`background:${moodOf(e.mood)?.color || 'var(--surface-3)'}`}></span>
              <span class="journal-itemtext"><b>${shortDate(e.date)}</b><span class="muted ellipsis">${snippet(e)}</span></span></button>`)}
            ${!found.length && html`<p class="muted small pad">${needle ? 'No entry matches.' : 'Your entries will be listed here.'}</p>`}
          </div>`}
      </aside>`}
      <main class="journal-main">
        ${locked ? html`<${Unlock} onUnlock=${unlock} />` : view === 'moods' ? html`<${MoodChart} entries=${entries} today=${today} onPick=${go} />` : html`
          <div class="journal-page">
            <div class="row journal-head">
              <h2 class="grow">${longDate(date)}${date === today ? html` <span class="chip">Today</span>` : ''}</h2>
              ${encrypted && html`<span class="muted small" title="Encrypted in this browser"><${Icon} name="shield-check" size=${13} /> Encrypted</span>`}
              <${SaveState} status=${saver.status} />
              ${current && html`<${IconButton} icon="trash-2" title="Delete entry" onClick=${remove} />`}
            </div>
            ${draft?.error && html`<p class="journal-error" role="alert">This entry was encrypted with a different passphrase and cannot be read.</p>`}
            ${draft && draft.date === date && !draft.error ? html`
              <div class="journal-moods" role="radiogroup" aria-label="Mood">
                <span class="muted small">How was the weather inside?</span>
                ${MOODS.map((m) => html`<button type="button" key=${m.v} role="radio" aria-checked=${draft.mood === m.v} class=${cls('journal-mood', draft.mood === m.v && 'on')} style=${`--mood:${m.color}`}
                  title=${draft.mood === m.v ? 'Click again to clear' : m.name} onClick=${() => edit({ mood: draft.mood === m.v ? null : m.v })}><${Icon} name=${m.icon} size=${16} /><span>${m.name}</span></button>`)}
              </div>
              ${promptsOff ? html`<button type="button" class="journal-promptoff" onClick=${() => setPromptsOff(false)}><${Icon} name="sprout" size=${13} /> Show a writing prompt</button>` : html`
                <div class="journal-prompt"><${Icon} name="sprout" size=${18} /><span class="grow">${promptFor(date, promptShift)}</span>
                  <${Button} small onClick=${usePrompt}>Use</${Button}>
                  <${IconButton} icon="refresh-cw" title="Another prompt" onClick=${() => setPromptShift(promptShift + 1)} />
                  <${IconButton} icon="x" title="Hide prompts" onClick=${() => setPromptsOff(true)} /></div>`}
              <textarea ref=${text} class="journal-text" aria-label="Journal entry" spellcheck="true" value=${draft.body}
                placeholder=${date === today ? 'What happened today?' : 'What do you remember from this day?'} onInput=${(e) => edit({ body: e.target.value })}></textarea>
              <div class="row journal-foot"><${TagEditor} key=${date} tags=${draft.tags} all=${allTags} onChange=${(tags) => edit({ tags })} onFind=${(q) => { setQuery(q); setDrawer(true); }} />
                <span class="muted small">${words(draft.body)} ${words(draft.body) === 1 ? 'word' : 'words'}</span></div>
              ${memories.length > 0 && html`<section class="journal-memories"><h3>On this day</h3>
                ${memories.map((m) => html`<button type="button" class="journal-memory" key=${m.label} onClick=${() => go(m.e.date)}>
                  <b>${m.label}</b><span class="muted small">${shortDate(m.e.date)}${m.e.mood ? ` · ${moodOf(m.e.mood).name}` : ''}</span><span>${m.e.body.slice(0, 160)}</span></button>`)}</section>`}
            ` : !draft?.error && html`<p class="muted">Opening…</p>`}
          </div>`}
      </main>
    </div>
  </div>`;
}

export default function mount(el, ctx) {
  if (!document.getElementById('css-journal')) document.head.append(Object.assign(document.createElement('link'), { id: 'css-journal', rel: 'stylesheet', href: '/apps/journal/style.css' }));
  render(html`<${Journal} ctx=${ctx} />`, el);
  return () => render(null, el);
}
