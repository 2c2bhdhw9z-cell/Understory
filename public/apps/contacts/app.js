// Contacts: people with avatars, tags and birthdays; vCard in and out; duplicate merging.
import {
  html, render, useState, useEffect, useRef, useMemo, useCollection, usePref, useAutosave,
  Button, IconButton, Icon, EmptyState, SearchBox, SaveState, Switch, cls, downloadBlob,
} from '@os/ui';
import { Roots, docRef } from '/core/roots.js';
import { isPhone } from '/core/device.js';
import * as M from './model.js';

const BDAY = 'contact-bday:';
const EMPTY = { name: '', email: '', phone: '', org: '', birthday: '', address: '', notes: '', account: '', tags: [], favorite: false, color: '' };
const SORTS = { name: 'First name', last: 'Last name', org: 'Company', recent: 'Recently added' };
const lastName = (c) => String(c.name || '').trim().split(/\s+/).pop();

function Avatar({ c, size = 34 }) {
  return html`<span class="contacts-avatar" aria-hidden="true" style=${`width:${size}px;height:${size}px;font-size:${Math.round(size * 0.38)}px;background:${M.colorFor(c)}`}>${M.initials(c.name || c.email)}</span>`;
}

/** Makes the server's yearly birthday reminders match the contacts, however they changed. */
async function syncReminders(ctx, docs) {
  const have = (await ctx.reminders.list()).filter((r) => r.id.startsWith(BDAY));
  const want = new Map();
  for (const c of docs) {
    const at = c.birthdayReminder === false ? null : M.reminderAt(c.birthday, new Date(), have.find((r) => r.id === BDAY + c.id)?.at);
    if (at) want.set(BDAY + c.id, { at, repeat: 'yearly', title: `${c.name || 'A contact'} has a birthday today`, body: M.birthdayText(c.birthday), args: { id: c.id, collection: 'contacts' } });
  }
  for (const r of have) if (!want.has(r.id)) await ctx.reminders.remove(r.id);
  for (const [id, r] of want) {
    const old = have.find((x) => x.id === id);
    if (!old || old.at !== r.at || old.title !== r.title) await ctx.reminders.set(id, r);
  }
}

function Detail({ ctx, col, contact, saver, users, tagNames, actions, narrow }) {
  const [draft, setDraft] = useState(contact);
  const [tag, setTag] = useState('');
  const patch = useRef({});
  const nameInput = useRef();
  useEffect(() => { if (!saver.dirty && !Object.keys(patch.current).length) setDraft(contact); }, [contact.updatedAt]);
  useEffect(() => { if (!contact.name && !contact.email && !contact.phone) nameInput.current?.focus(); }, []);

  const set = (field, value) => {
    setDraft((d) => ({ ...d, [field]: value }));
    patch.current[field] = value;
    const id = contact.id;
    saver.queue({ ...patch.current }, Object.assign(async (v) => {
      try { await col.update(id, v); } catch (e) { if (e.status !== 404) throw e; }
      for (const k in v) if (patch.current[k] === v[k]) delete patch.current[k];
    }, { key: id }));
  };
  const addTag = (text = tag) => {
    const name = text.trim().replace(/^#|,+$/g, '').slice(0, 30);
    setTag('');
    if (name && !(draft.tags || []).includes(name)) set('tags', [...(draft.tags || []), name]);
  };
  const copy = async (text, what) => {
    try { await navigator.clipboard.writeText(text); } catch {
      const box = Object.assign(document.createElement('textarea'), { value: text });
      document.body.append(box); box.select(); document.execCommand('copy'); box.remove();
    }
    ctx.toast(`${what} copied`);
  };
  const field = (key, label, type = 'text', extra = {}, copyable) => html`<div class="contacts-field"><span>${label}</span>
    <div class="contacts-inputrow"><input class="input" type=${type} aria-label=${label} value=${draft[key] || ''} onInput=${(e) => set(key, e.target.value)} ...${extra} />
    ${copyable && draft[key] && html`<${IconButton} icon="copy" size=${14} title=${`Copy ${label.toLowerCase()}`} onClick=${() => copy(draft[key], label)} />`}</div></div>`;
  const noYear = (draft.birthday || '').startsWith('--');
  const next = M.nextBirthday(draft.birthday);

  return html`<section class="contacts-detail" aria-label="Contact details">
    <header class="contacts-head">
      ${narrow && html`<${IconButton} icon="arrow-left" title="Back to the list" onClick=${() => actions.select(null)} />`}
      <${Avatar} c=${draft} size=${56} />
      <input ref=${nameInput} class="input contacts-name" aria-label="Name" placeholder="Name" value=${draft.name || ''} onInput=${(e) => set('name', e.target.value)} />
      <${IconButton} icon="star" class=${cls('contacts-star', draft.favorite && 'on')} active=${!!draft.favorite} title=${draft.favorite ? 'Remove from favourites' : 'Add to favourites'} onClick=${() => set('favorite', !draft.favorite)} />
    </header>
    <div class="contacts-actions">
      <${Button} icon="mail" small onClick=${() => actions.writeMail(contact.id)}>Write mail<//>
      <${Button} icon="download" small onClick=${(e) => actions.exportMenu(e, [contact.id], `${(draft.name || 'contact').replace(/[\\/:*?"<>|]+/g, ' ')}.vcf`)}>Export vCard<//>
      <${Button} icon="trash-2" small variant="danger" onClick=${() => actions.remove(contact.id)}>Delete<//>
    </div>
    <div class="contacts-form">
      ${field('email', 'Email', 'email', {}, true)}
      ${field('phone', 'Phone', 'tel', {}, true)}
      ${field('org', 'Company')}
      ${field('account', 'Account here (for Mail)', 'text', { list: 'contacts-accounts', placeholder: 'username' })}
      <datalist id="contacts-accounts">${users.map((u) => html`<option key=${u.id} value=${u.username}>${u.displayName}</option>`)}</datalist>
      <div class="contacts-field contacts-wide"><span>Birthday</span>
        <div class="row wrap">
          <input class="input" type="date" aria-label="Birthday" value=${(draft.birthday || '').replace(/^--/, '2000-')}
            onInput=${(e) => { const v = e.target.value; set('birthday', !v ? '' : noYear ? '-' + v.slice(4) : v); }} />
          <label class="row small"><input type="checkbox" checked=${noYear} disabled=${!draft.birthday}
            onChange=${(e) => set('birthday', e.target.checked ? '--' + draft.birthday.slice(5) : '2000-' + draft.birthday.slice(2))} /> Year unknown</label>
          ${draft.birthday && html`<${IconButton} icon="x" size=${13} title="Clear birthday" onClick=${() => set('birthday', '')} />`}
        </div>
        ${next && html`<div class="contacts-next small">${M.daysText(next.days)}${next.age ? ` · turns ${next.age}` : ''}</div>
          <${Switch} checked=${draft.birthdayReminder !== false} onChange=${(v) => set('birthdayReminder', v)} label="Remind me every year at 09:00" />`}
      </div>
      <label class="contacts-field contacts-wide"><span>Address</span>
        <textarea class="input" rows="2" aria-label="Address" value=${draft.address || ''} onInput=${(e) => set('address', e.target.value)}></textarea></label>
      <div class="contacts-field contacts-wide"><span>Tags and groups</span>
        <div class="contacts-tags">
          ${(draft.tags || []).map((t) => html`<span class="chip" key=${t}>${t}<button type="button" aria-label=${`Remove tag ${t}`} onClick=${() => set('tags', draft.tags.filter((x) => x !== t))}>×</button></span>`)}
          <input class="input" aria-label="Add a tag" placeholder="Add a tag, press Enter" list="contacts-tagnames" value=${tag}
            onInput=${(e) => (e.target.value.includes(',') ? addTag(e.target.value) : setTag(e.target.value))}
            onKeyDown=${(e) => { if (e.key === 'Enter') { e.preventDefault(); addTag(); } }} onBlur=${() => tag && addTag()} />
          <datalist id="contacts-tagnames">${tagNames.map((t) => html`<option key=${t} value=${t}></option>`)}</datalist>
        </div>
      </div>
      <label class="contacts-field contacts-wide"><span>Notes</span>
        <textarea class="input" rows="4" aria-label="Notes" value=${draft.notes || ''} onInput=${(e) => set('notes', e.target.value)}></textarea></label>
      <div class="contacts-field contacts-wide"><span>Avatar colour</span>
        <div class="contacts-swatches" role="group" aria-label="Avatar colour">
          <button type="button" class=${cls('btn btn-small', !draft.color && 'active')} onClick=${() => set('color', '')}>Automatic</button>
          ${M.PALETTE.map((c, i) => html`<button type="button" key=${c} class=${cls('contacts-swatch', draft.color === c && 'on')} style=${`background:${c}`} aria-label=${`Colour ${i + 1}`} aria-pressed=${draft.color === c} onClick=${() => set('color', c)}></button>`)}
        </div>
      </div>
    </div>
    <${Roots} ctx=${ctx} item=${docRef('contacts', contact.id)} />
    <div class="contacts-foot"><${SaveState} status=${saver.status} /></div>
  </section>`;
}

function Duplicates({ groups, merge, close }) {
  const [left, setLeft] = useState(groups);
  const [busy, setBusy] = useState(false);
  const run = async (list) => {
    setBusy(true);
    await merge(list);
    const rest = left.filter((g) => !list.includes(g));
    setBusy(false);
    if (rest.length) setLeft(rest); else close(null);
  };
  return html`<h3>Possible duplicates</h3>
    <div class="body contacts-dups">${left.map((g) => html`<div class="card contacts-dup" key=${g.items[0].id}>
      <div class="row"><span class="muted small grow">Same ${g.why.join(' and ')}</span><${Button} small variant="primary" disabled=${busy} onClick=${() => run([g])}>Merge these ${g.items.length}<//></div>
      ${g.items.map((c) => html`<div class="row" key=${c.id}><${Avatar} c=${c} size=${26} /><strong>${c.name || 'No name'}</strong><span class="muted small ellipsis">${[c.email, c.phone, c.org].filter(Boolean).join(' · ')}</span></div>`)}
    </div>`)}</div>
    <div class="actions"><${Button} onClick=${() => close(null)}>Close<//><${Button} variant="primary" disabled=${busy} onClick=${() => run(left)}>Merge all<//></div>`;
}

function Contacts({ ctx }) {
  const [docs, col] = useCollection(ctx, 'contacts');
  const [openId, setOpenId] = useState(ctx.args?.id || null);
  const [view, setView] = useState('all');
  const [query, setQuery] = useState('');
  const [sort, setSort] = usePref(ctx, 'sort', 'name');
  const [users, setUsers] = useState([]);
  const [width, setWidth] = useState(900);
  const [picked, setPicked] = useState(null); // ids ticked while selecting, else null
  const saver = useAutosave(ctx, () => {}, 500);
  const root = useRef();
  const filePick = useRef();
  const openRef = useRef(openId);
  openRef.current = openId;
  const fresh = useRef(null); // the card just made, with what the view filled in for it
  const narrow = width < 620;

  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setWidth(e.contentRect.width));
    ro.observe(root.current);
    ctx.api.get('/api/users').then(setUsers).catch(() => {});
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    if (!docs) return;
    const t = setTimeout(() => syncReminders(ctx, docs).catch(() => {}), 500);
    return () => clearTimeout(t);
  }, [docs]);
  // The window may close before that timer fires: once the last edits are saved, match the reminders again.
  useEffect(() => () => { saver.flush().then(async () => syncReminders(ctx, await col.list())).catch(() => {}); }, []);

  const tags = useMemo(() => {
    const out = new Map();
    for (const c of docs || []) for (const t of c.tags || []) out.set(t, (out.get(t) || 0) + 1);
    return [...out].sort((a, b) => a[0].localeCompare(b[0]));
  }, [docs]);
  const birthdays = useMemo(() => (docs || []).map((c) => ({ c, next: M.nextBirthday(c.birthday) })).filter((x) => x.next).sort((a, b) => a.next.days - b.next.days), [docs]);

  const q = query.trim().toLowerCase();
  const matches = (c) => !q || [c.name, c.email, c.phone, c.org, c.notes, c.address, ...(c.tags || [])].join('\n').toLowerCase().includes(q)
    || (/^[\d\s+()-]+$/.test(q) && String(c.phone || '').replace(/\D/g, '').includes(q.replace(/\D/g, '') || '#'));
  const key = { name: (c) => c.name || '￿', last: (c) => (c.name ? lastName(c) + ' ' + c.name : '￿'), org: (c) => (c.org || '￿') + ' ' + c.name };
  const shown = view === 'bdays' ? birthdays.map((x) => x.c).filter(matches)
    : (docs || []).filter((c) => (view === 'all' || (view === 'fav' && c.favorite) || (view.startsWith('tag:') && (c.tags || []).includes(view.slice(4)))) && matches(c))
      .sort(sort === 'recent' ? (a, b) => b.createdAt - a.createdAt : (a, b) => key[sort](a).localeCompare(key[sort](b)));
  const current = docs?.find((d) => d.id === openId) || null;

  const dropBlank = async (id) => {
    await saver.flush();
    const d = await col.get(id).catch(() => null);
    if (d && abandoned(d)) await col.remove(id).catch(() => {});
  };
  // A new card nobody filled in does not stay behind, even if the open group gave it a tag or a star.
  const abandoned = (d) => M.isBlank(d) || (fresh.current?.id === d.id && M.isBlank({ ...d, tags: [], favorite: false }) && fresh.current.given === `${d.tags}|${d.favorite}`);
  const select = (id) => {
    const prev = openRef.current;
    openRef.current = id;
    setOpenId(id);
    ctx.remember(id ? { id } : {});
    if (prev && prev !== id) dropBlank(prev);
  };
  useEffect(() => ctx.onClose(() => { if (openRef.current) dropBlank(openRef.current); }), []);

  // Walking off to a group in the sidebar leaves an untouched new card too.
  const showView = async (next) => {
    setView(next);
    const id = openRef.current;
    if (!id) return;
    await saver.flush();
    const d = await col.get(id).catch(() => null);
    if (d && abandoned(d) && openRef.current === id) select(null);
  };

  const create = async () => {
    await saver.flush();
    const open = openRef.current && await col.get(openRef.current).catch(() => null);
    if (open && abandoned(open)) return root.current.querySelector('[aria-label="Name"]')?.focus();
    const d = await col.create({ ...EMPTY, tags: view.startsWith('tag:') ? [view.slice(4)] : [], favorite: view === 'fav' });
    fresh.current = { id: d.id, given: `${d.tags}|${d.favorite}` };
    setQuery('');
    if (view === 'bdays') setView('all');
    select(d.id);
  };
  const remove = async (id) => {
    await saver.flush();
    const doc = await col.remove(id);
    if (openRef.current === id) { openRef.current = null; setOpenId(null); ctx.remember({}); }
    ctx.toast(`Deleted ${doc.name || 'contact'}`, { action: 'Undo', onAction: async () => { await col.create(doc); select(doc.id); } });
  };
  const toggleFav = async (c) => { await saver.flush(); await col.update(c.id, { favorite: !c.favorite }); };

  const writeMail = async (id) => {
    await saver.flush();
    const c = await col.get(id);
    const people = await ctx.api.get('/api/users').catch(() => []);
    const low = (s) => String(s || '').trim().toLowerCase().replace(/^@/, '');
    // Never guess past an outside email address, or towards yourself: the letter could reach the wrong person.
    const u = c.account ? people.find((x) => low(x.username) === low(c.account))
      : !String(c.email || '').includes('@') && people.find((x) => x.id !== ctx.user.id && ([low(c.email), low(c.name)].includes(low(x.username)) || (c.name && low(x.displayName) === low(c.name))));
    if (u) return ctx.openApp('mail', { to: u.username });
    if (c.account) return ctx.alert(`There is no account called “${c.account}” on this server. Check “Account here”.`);
    if (!c.email) return ctx.alert(`${c.name || 'This contact'} has no account on this server. Fill in “Account here” or an email address first.`);
    if (await ctx.confirm(`Understory Mail reaches accounts on this server; to write to one, fill in “Account here”. Open your computer’s mail program for ${c.email} instead?`, { title: 'Send outside Understory', ok: 'Open' })) {
      Object.assign(document.createElement('a'), { href: `mailto:${c.email}` }).click();
    }
  };

  // ---------------------------------------------------------------- several at once
  const chosen = (docs || []).filter((c) => picked?.includes(c.id));
  const pick = (id) => setPicked((p) => (p?.includes(id) ? p.filter((x) => x !== id) : [...(p || []), id]));
  const removeChosen = async () => {
    await saver.flush();
    const gone = [];
    for (const c of chosen) gone.push(await col.remove(c.id));
    if (gone.some((c) => c.id === openRef.current)) { openRef.current = null; setOpenId(null); ctx.remember({}); }
    setPicked(null);
    ctx.toast(`Deleted ${gone.length} ${gone.length === 1 ? 'contact' : 'contacts'}`, { action: 'Undo', onAction: async () => { for (const c of gone) await col.create(c); } });
  };
  const tagChosen = async () => {
    const name = String((await ctx.prompt('Tag or group name', { title: `Tag ${chosen.length} selected`, ok: 'Add tag' })) || '').trim().slice(0, 30);
    if (!name) return;
    await saver.flush();
    for (const c of chosen) if (!(c.tags || []).includes(name)) await col.update(c.id, { tags: [...(c.tags || []), name] });
    ctx.toast(`Tagged ${chosen.length} with “${name}”`);
  };
  const favChosen = async () => {
    await saver.flush();
    const on = !chosen.every((c) => c.favorite);
    for (const c of chosen) await col.update(c.id, { favorite: on });
  };

  const importText = async (text, from) => {
    const cards = M.parseVCards(text);
    if (!cards.length) return ctx.toast(`No contacts found in ${from}`);
    const have = await col.list();
    const fresh = cards.filter((c, i) => !have.some((h) => M.sameCard(h, c)) && cards.findIndex((o) => M.sameCard(o, c)) === i);
    const made = [];
    for (const c of fresh) made.push(await col.create(c));
    const skipped = cards.length - made.length;
    setView('all');
    setQuery('');
    ctx.toast(`Imported ${made.length} ${made.length === 1 ? 'contact' : 'contacts'} from ${from}${skipped ? `, ${skipped} already here` : ''}`,
      made.length ? { action: 'Undo', onAction: async () => { for (const d of made) await col.remove(d.id).catch(() => {}); } } : undefined);
    if (made.length === 1) select(made[0].id);
  };
  const importPath = async (path, ask) => {
    try {
      const text = await ctx.fs.readText(path);
      const name = ctx.paths.basename(path);
      const n = M.parseVCards(text).length;
      if (ask && n && !(await ctx.confirm(`Import ${n} ${n === 1 ? 'contact' : 'contacts'} from ${name}?`, { title: 'Import contacts', ok: 'Import' }))) return;
      await importText(text, name);
    } catch (e) { ctx.toast(e.message); }
  };
  const importMenu = (e) => ctx.contextMenu(e, [
    { label: 'vCard from this computer…', icon: 'upload', onClick: () => filePick.current.click() },
    { label: 'vCard from Files…', icon: 'folder-open', onClick: async () => { const p = await ctx.pickFile({ extensions: ['.vcf'] }); if (p) importPath(p); } },
  ]);
  const exportMenu = (e, ids, name) => {
    if (!ids.length) return ctx.toast('There is nothing to export yet.');
    const data = async () => { await saver.flush(); const all = await col.list(); return M.toVCards(all.filter((c) => ids.includes(c.id))); };
    ctx.contextMenu(e, [
      { label: 'Download .vcf', icon: 'download', onClick: async () => downloadBlob(name, await data(), 'text/vcard') },
      { label: 'Save to Files…', icon: 'save', onClick: async () => {
        const path = await ctx.saveFile({ defaultName: name, extensions: ['.vcf'], folder: '/Documents' });
        if (!path) return;
        await ctx.fs.write(path, await data());
        ctx.toast(`Saved ${ctx.paths.basename(path)}`);
      } },
    ]);
  };

  const merge = async (groups) => {
    const done = [];
    for (const g of groups) {
      const { keep, remove: rest, merged } = M.mergeContacts(g.items);
      await col.put(keep.id, merged);
      for (const r of rest) {
        const links = await ctx.api.get(`/api/links?ref=${encodeURIComponent(docRef('contacts', r.id))}`).catch(() => []);
        for (const l of links) await ctx.api.post('/api/links', { a: docRef('contacts', keep.id), b: l.type === 'file' ? `file:${l.id}` : docRef(l.collection, l.id) }).catch(() => {});
        await col.remove(r.id);
      }
      done.push({ keep, rest });
    }
    const n = done.reduce((s, d) => s + d.rest.length, 0);
    if (done.some((d) => d.rest.some((r) => r.id === openRef.current))) { openRef.current = null; setOpenId(null); }
    ctx.toast(`Merged away ${n} duplicate ${n === 1 ? 'card' : 'cards'}`, { action: 'Undo', onAction: async () => {
      for (const d of done) { await col.put(d.keep.id, d.keep); for (const r of d.rest) await col.create(r); }
    } });
  };
  const dedupe = async () => {
    await saver.flush();
    const groups = M.findDuplicates((await col.list()).filter((c) => !M.isBlank(c)));
    if (!groups.length) return ctx.toast('No duplicates found.');
    ctx.modal(({ close }) => html`<${Duplicates} groups=${groups} merge=${merge} close=${close} />`, { wide: true });
  };

  useEffect(() => {
    const take = (a) => {
      if (a?.path) { ctx.remember({}); importPath(a.path, true); }
      else if (a?.id) { setView('all'); setQuery(''); select(a.id); }
    };
    if (ctx.args?.path) take(ctx.args);
    return ctx.onArgs(take);
  }, []);

  // A phone has no room for every button: the rarer ones share one menu.
  const moreMenu = (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    const at = { x: r.left, y: r.bottom + 4 };
    ctx.contextMenu(at, [
      { label: 'Find duplicates', icon: 'copy', onClick: dedupe },
      { label: 'Import…', icon: 'upload', onClick: () => importMenu(at) },
      { label: 'Export…', icon: 'download', onClick: () => exportMenu(at, shown.map((c) => c.id), 'contacts.vcf') },
    ]);
  };

  const rowMenu = (e, c) => ctx.contextMenu(e, [
    { label: 'Open', icon: 'users', onClick: () => select(c.id) },
    { label: c.favorite ? 'Remove from favourites' : 'Add to favourites', icon: 'star', onClick: () => toggleFav(c) },
    { label: 'Write mail', icon: 'mail', onClick: () => writeMail(c.id) },
    'separator',
    { label: 'Delete', icon: 'trash-2', danger: true, onClick: () => remove(c.id) },
  ]);
  const listKeys = (e, c) => {
    if (e.key === 'Delete') { e.preventDefault(); remove(c.id); }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const next = shown[shown.findIndex((x) => x.id === c.id) + (e.key === 'ArrowDown' ? 1 : -1)];
    if (next) { select(next.id); root.current.querySelector(`[data-id="${next.id}"] .contacts-rowmain`)?.focus(); }
  };

  const sideItem = (id, icon, label, count) => html`<button type="button" class=${cls('side-item', view === id && 'active')} onClick=${() => showView(id)}>
    <${Icon} name=${icon} size=${15} /><span class="grow ellipsis">${label}</span><span class="count">${count}</span></button>`;
  const soon = birthdays.filter((x) => x.next.days <= 30).length;
  const showList = !narrow || !current;
  const showDetail = !narrow || !!current;

  const phone = isPhone();
  return html`<div class=${cls('app contacts', narrow && 'narrow', current && 'reading')} ref=${root}>
    <div class="toolbar">
      <${Button} icon="plus" variant="primary" onClick=${create}>New contact<//>
      ${phone ? html`<${IconButton} icon="more-horizontal" title="Import, export, duplicates" class="contacts-more" onClick=${moreMenu} />` : html`
      <${Button} icon="upload" variant="ghost" onClick=${importMenu}>Import<//>
      <${Button} icon="download" variant="ghost" onClick=${(e) => exportMenu(e, shown.map((c) => c.id), 'contacts.vcf')}>Export<//>
      <${Button} icon="copy" variant="ghost" onClick=${dedupe}>Find duplicates<//>`}
      ${phone && html`<span class="contacts-break"></span>`}
      <${Button} icon="list-checks" variant="ghost" active=${!!picked} onClick=${() => setPicked(picked ? null : [])}>Select<//>
      <div class="spacer"></div>
      <${SearchBox} value=${query} onInput=${setQuery} placeholder="Search contacts" />
      <select class="input contacts-sort" aria-label="Sort by" value=${sort} onChange=${(e) => setSort(e.target.value)}>
        ${Object.entries(SORTS).map(([v, l]) => html`<option value=${v} key=${v}>${l}</option>`)}
      </select>
      ${narrow && html`<select class="input" aria-label="Show" value=${view} onChange=${(e) => showView(e.target.value)}>
        <option value="all">All contacts</option><option value="fav">Favourites</option><option value="bdays">Birthdays</option>
        ${tags.map(([t]) => html`<option value=${'tag:' + t} key=${t}>Tag: ${t}</option>`)}
      </select>`}
      <input ref=${filePick} type="file" accept=".vcf,text/vcard" class="hidden" aria-label="vCard file"
        onChange=${async (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) importText(await f.text(), f.name); }} />
    </div>
    <div class="app-row">
      ${!narrow && html`<nav class="sidebar contacts-side">
        ${sideItem('all', 'users', 'All contacts', docs?.length || 0)}
        ${sideItem('fav', 'star', 'Favourites', (docs || []).filter((c) => c.favorite).length)}
        ${sideItem('bdays', 'heart', 'Birthdays', soon)}
        ${tags.length > 0 && html`<div class="side-title">Tags and groups</div>`}
        ${tags.map(([t, n]) => sideItem('tag:' + t, 'tag', t, n))}
      </nav>`}
      ${showList && html`<div class=${cls('contacts-list', !current && 'full')} role="list" aria-label="Contacts">
        ${picked && html`<div class="contacts-bulk" role="toolbar" aria-label="Selected contacts">
          <strong class="small">${chosen.length} selected</strong>
          <${Button} small onClick=${() => setPicked(chosen.length === shown.length ? [] : shown.map((c) => c.id))}>${shown.length && chosen.length === shown.length ? 'None' : 'All'}<//>
          <${Button} small icon="tag" disabled=${!chosen.length} onClick=${tagChosen}>Tag<//>
          <${Button} small icon="star" disabled=${!chosen.length} onClick=${favChosen}>Favourite<//>
          <${Button} small icon="download" disabled=${!chosen.length} onClick=${(e) => exportMenu(e, chosen.map((c) => c.id), 'selected.vcf')}>Export selected<//>
          <${Button} small icon="trash-2" variant="danger" disabled=${!chosen.length} onClick=${removeChosen}>Delete selected<//>
        </div>`}
        ${view === 'bdays' && html`<div class="contacts-listhead muted small">Next birthdays first. The sidebar number counts those within 30 days.</div>`}
        ${shown.map((c) => {
          const b = view === 'bdays' ? M.nextBirthday(c.birthday) : null;
          return html`<div role="listitem" key=${c.id} data-id=${c.id} class=${cls('contacts-row', c.id === openId && 'active')} onContextMenu=${(e) => rowMenu(e, c)}>
            ${picked && html`<input type="checkbox" class="contacts-check" aria-label=${`Select ${c.name || 'contact'}`} checked=${picked.includes(c.id)} onChange=${() => pick(c.id)} />`}
            <button type="button" class="contacts-rowmain" onClick=${(e) => (picked || e.ctrlKey || e.metaKey ? pick(c.id) : select(c.id))} onKeyDown=${(e) => listKeys(e, c)}>
              <${Avatar} c=${c} />
              <span class="contacts-rowtext"><strong class="ellipsis">${c.name || 'No name'}</strong>
                <span class="ellipsis muted small">${b ? [b.age && `turns ${b.age}`, M.birthdayText(c.birthday).replace(/,? \d{4}$/, '')].filter(Boolean).join(' · ') : c.org || c.email || c.phone}</span></span>
              ${b && html`<span class=${cls('chip', b.days <= 7 && 'contacts-soon')}>${M.daysText(b.days)}</span>`}
            </button>
            <${IconButton} icon="star" size=${14} class=${cls('contacts-star', c.favorite && 'on')} title=${`${c.favorite ? 'Unfavourite' : 'Favourite'} ${c.name || 'contact'}`} onClick=${() => toggleFav(c)} />
          </div>`;
        })}
        ${docs && !shown.length && (docs.length === 0
          ? html`<${EmptyState} icon="users" title="No contacts yet" hint="Add someone, or import a vCard file."><${Button} variant="primary" icon="plus" onClick=${create}>Add a contact<//><//>`
          : html`<${EmptyState} icon="search" title=${q ? 'Nothing matches' : view === 'fav' ? 'No favourites yet' : view === 'bdays' ? 'No birthdays yet' : 'Nobody here'} hint=${view === 'bdays' ? 'Add a birthday to a contact and it appears here.' : view === 'fav' ? 'Press the star beside a contact.' : 'Try another search or group.'} />`)}
      </div>`}
      ${showDetail && (current
        ? html`<${Detail} key=${current.id} ctx=${ctx} col=${col} contact=${current} saver=${saver} users=${users} narrow=${narrow}
            tagNames=${tags.map(([t]) => t)} actions=${{ select, remove, writeMail, exportMenu }} />`
        : docs?.length > 0 && html`<div class="contacts-detail contacts-none"><${EmptyState} icon="users" title="Pick a contact" hint="Or press New contact." /></div>`)}
    </div>
  </div>`;
}

export default function mount(el, ctx) {
  if (!document.getElementById('css-contacts')) document.head.append(Object.assign(document.createElement('link'), { id: 'css-contacts', rel: 'stylesheet', href: '/apps/contacts/style.css' }));
  render(html`<${Contacts} ctx=${ctx} />`, el);
  return () => render(null, el);
}
