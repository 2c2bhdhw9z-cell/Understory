// Mail: inbox, drafts, sent, archive and trash between the accounts on this server.
import {
  html, render, useState, useEffect, useLayoutEffect, useRef, useMemo, useAutosave, SaveState, Button, IconButton, Icon, EmptyState,
  SearchBox, Segmented, Sidebar, SideItem, fmt, cls,
} from '@os/ui';
import { marked } from 'marked';
import { isTouch } from '/core/device.js';
import DOMPurify from 'dompurify';

const FILES_DRAG = 'application/x-understory-files'; // what the Files app puts on a drag
const FOLDERS = [
  ['inbox', 'Inbox', 'inbox'], ['starred', 'Starred', 'star'], ['drafts', 'Drafts', 'file-text'],
  ['sent', 'Sent', 'send'], ['archive', 'Archive', 'archive'], ['trash', 'Trash', 'trash-2'],
];
const EMPTY = {
  inbox: ['inbox', 'Your inbox is empty', 'Letters addressed to you arrive here.'],
  starred: ['star', 'No starred mail', 'Use the star on a message to keep it here.'],
  drafts: ['file-text', 'No drafts', 'Unsent letters save themselves here.'],
  sent: ['send', 'Nothing sent yet', 'Press Compose to write your first letter.'],
  archive: ['archive', 'The archive is empty', 'Archive mail to tidy the inbox without deleting it.'],
  trash: ['trash-2', 'The trash is empty', 'Deleted mail waits here until you empty it.'],
};

/** Another person wrote this text, so it may format itself but never style, submit, load or navigate the desktop. */
function safeBody(text) {
  const box = document.createElement('template');
  box.innerHTML = DOMPurify.sanitize(marked.parse(String(text || ''), { gfm: true, breaks: true }), {
    FORBID_TAGS: ['style', 'form', 'input', 'button', 'textarea', 'select', 'option', 'video', 'audio', 'source', 'iframe', 'svg', 'math', 'dialog', 'map', 'area'],
    FORBID_ATTR: ['style', 'class', 'id', 'name', 'background', 'srcset', 'poster', 'autofocus', 'popover', 'popovertarget'],
  });
  for (const a of box.content.querySelectorAll('a')) { a.target = '_blank'; a.rel = 'noopener noreferrer'; }
  for (const img of box.content.querySelectorAll('img')) {
    if (!/^data:image\//.test(img.getAttribute('src') || '')) img.replaceWith(img.getAttribute('alt') || '[picture]');
  }
  return box.innerHTML;
}

const initials = (name) => String(name || '?').trim().slice(0, 1).toUpperCase();
const Avatar = ({ p, size = 32 }) => html`<span class="mail-avatar" style=${`background:${p.color};width:${size}px;height:${size}px;font-size:${Math.round(size * 0.45)}px`} aria-hidden="true">${initials(p.displayName)}</span>`;
const stamp = (t) => (fmt.iso(t) === fmt.iso() ? fmt.time(t) : fmt.shortDate(t));
const plain = (s) => String(s || '').replace(/^>.*$/gm, '').replace(/[*_#`[\]]/g, '').replace(/\s+/g, ' ').trim().slice(0, 120);
const names = (list) => list.map((p) => p.displayName).join(', ');
const prefixed = (prefix, subject) => `${prefix}: ${String(subject || '').replace(/^((re|fwd):\s*)+/i, '')}`;
const quote = (m) => `\n\n---\nOn ${fmt.dateTime(m.createdAt)}, ${m.from.displayName} wrote:\n\n${m.body.split('\n').map((l) => `> ${l}`).join('\n')}`;
const forwarded = (m) => `\n\n---\n**Forwarded letter**  \nFrom: ${m.from.displayName} (@${m.from.username})  \nDate: ${fmt.dateTime(m.createdAt)}  \nSubject: ${m.subject || '(no subject)'}  \nTo: ${names(m.to)}\n\n${m.body}`;

function Recipients({ value, users, onChange, autoFocus, pending }) {
  const [text, setText] = useState('');
  const [at, setAt] = useState(0);
  const [shut, setShut] = useState(false);
  const [problem, setProblem] = useState('');
  const input = useRef();
  // Before paint: a late focus() would pull the keyboard away from a field already clicked.
  useLayoutEffect(() => { if (autoFocus) input.current.focus(); }, []);
  const needle = text.trim().replace(/^@/, '').toLowerCase();
  const free = users.filter((u) => !value.some((v) => v.id === u.id));
  const options = needle && !shut ? free.filter((u) => u.username.toLowerCase().includes(needle) || u.displayName.toLowerCase().includes(needle))
    .sort((a, b) => b.username.toLowerCase().startsWith(needle) - a.username.toLowerCase().startsWith(needle) || a.displayName.localeCompare(b.displayName)).slice(0, 7) : [];
  const add = (u) => { onChange([...value, u]); setText(''); setAt(0); setProblem(''); };
  const exact = () => free.find((u) => u.username.toLowerCase() === needle);
  pending.current = exact() || value.some((v) => v.username.toLowerCase() === needle) ? '' : text.trim();

  const key = (e) => {
    if (e.key === 'ArrowDown' && options.length) { e.preventDefault(); setAt((at + 1) % options.length); }
    else if (e.key === 'ArrowUp' && options.length) { e.preventDefault(); setAt((at + options.length - 1) % options.length); }
    else if ((e.key === 'Enter' || e.key === ',' || e.key === 'Tab') && needle && !e.ctrlKey && !e.metaKey) {
      const pick = exact() || options[at];
      if (pick) { e.preventDefault(); add(pick); }
      else if (e.key !== 'Tab') { e.preventDefault(); setProblem(`There is no account called “${needle}” on this server.`); }
    } else if (e.key === 'Backspace' && !text && value.length) onChange(value.slice(0, -1));
    else if (e.key === 'Escape' && options.length) { e.preventDefault(); e.stopPropagation(); setShut(true); }
  };

  return html`<div class="mail-field mail-to">
    <label for="mail-to-input">To</label>
    <div class="mail-chips" onClick=${() => input.current.focus()}>
      ${value.map((p) => html`<span class="chip" key=${p.id} title=${'@' + p.username}>${p.displayName}
        <button type="button" aria-label=${`Remove ${p.displayName}`} onClick=${() => onChange(value.filter((v) => v.id !== p.id))}>×</button></span>`)}
      <input id="mail-to-input" ref=${input} type="text" aria-label="To" autocomplete="off" value=${text} placeholder=${value.length ? '' : 'Name or username'}
        onInput=${(e) => { setText(e.target.value); setAt(0); setShut(false); setProblem(''); }} onKeyDown=${key}
        onBlur=${() => { const u = exact(); if (u) add(u); }} />
    </div>
    ${options.length > 0 && html`<div class="mail-suggest" role="listbox">${options.map((u, i) => html`
      <button type="button" role="option" aria-selected=${i === at} key=${u.id} class=${cls(i === at && 'active')}
        onMouseDown=${(e) => e.preventDefault()} onClick=${() => { add(u); input.current.focus(); }}>
        <${Avatar} p=${u} size=${22} /><span>${u.displayName}</span><span class="muted">@${u.username}</span></button>`)}</div>`}
    ${problem && html`<div class="mail-problem" role="alert">${problem}</div>`}
  </div>`;
}

function Attachments({ ctx, m, onRemove }) {
  if (!m.attachments.length) return null;
  const save = async (a) => {
    const folder = await ctx.pickFolder({ folder: '/Downloads', title: `Save ${a.name} to` });
    if (!folder) return;
    try {
      const file = await ctx.api.post(`/api/mail/${m.id}/att/${a.id}/save`, { folder });
      ctx.toast(`Saved as ${file.path}`, { action: 'Open', onAction: () => ctx.openPath(file.path) });
    } catch (e) { ctx.toast(e.message); }
  };
  const pictures = m.attachments.filter((a) => /^image\//.test(a.mime));
  return html`<div class="mail-atts">
    ${!onRemove && pictures.length > 0 && html`<div class="mail-pictures">${pictures.map((a) => html`
      <a key=${a.id} href=${`/api/mail/${m.id}/att/${a.id}`} target="_blank" rel="noopener" title=${`Open ${a.name}`}><img src=${`/api/mail/${m.id}/att/${a.id}`} alt=${a.name} loading="lazy" /></a>`)}</div>`}
    ${m.attachments.map((a) => html`<div class="mail-att" key=${a.id}>
    <${Icon} name=${a.mime.startsWith('image/') ? 'image' : 'paperclip'} size=${16} />
    <span class="grow ellipsis" title=${a.name}>${a.name}</span><span class="muted small">${fmt.bytes(a.size)}</span>
    ${onRemove ? html`<${IconButton} icon="x" title=${`Remove ${a.name}`} onClick=${() => onRemove(a)} />` : html`
      <${Button} small icon="save" onClick=${() => save(a)}>Save to Files<//>
      <a class="iconbtn" title=${`Download ${a.name}`} aria-label=${`Download ${a.name}`} href=${`/api/mail/${m.id}/att/${a.id}?download=1`} download=${a.name}><${Icon} name="download" size=${16} /></a>`}
  </div>`)}</div>`;
}

function Composer({ ctx, draft, users, onSent, onDiscard, onChanged }) {
  const [to, setTo] = useState(draft.to);
  const [subject, setSubject] = useState(draft.subject);
  const [body, setBody] = useState(draft.body);
  const [mode, setMode] = useState('write');
  const [busy, setBusy] = useState(false);
  const latest = useRef({ to: draft.to, subject: draft.subject, body: draft.body });
  const files = useRef(draft.attachments.length);
  files.current = draft.attachments.length;
  const done = useRef(false);
  const area = useRef();
  const unknown = useRef('');
  const saved = useRef(null);
  const url = `/api/mail/drafts/${draft.id}`;
  const payload = () => ({ to: latest.current.to.map((p) => p.username), subject: latest.current.subject, body: latest.current.body });
  const stamped = () => ({ ...payload(), rev: Date.now() });
  const saver = useAutosave(ctx, async ({ rev, ...v }) => { await ctx.api.put(url, { ...v, rev }); saved.current = JSON.stringify(v); }, 500);
  const change = (patch) => { Object.assign(latest.current, patch); saver.queue(stamped()); };

  useLayoutEffect(() => {
    // On a touch screen, opening a draft to read it must not push the keyboard up.
    if (draft.to.length && !isTouch()) { area.current?.focus(); area.current?.setSelectionRange(0, 0); }
  }, []);
  useEffect(() => {
    saved.current = JSON.stringify(payload());
    // A reload cannot wait for a save already on its way, so the newest words are sent at once.
    const leaving = () => { if (!done.current && JSON.stringify(payload()) !== saved.current) ctx.api.put(url, stamped()).catch(() => {}); };
    addEventListener('pagehide', leaving);
    // A letter left completely blank is not worth keeping.
    return () => {
      removeEventListener('pagehide', leaving);
      const v = latest.current;
      if (!done.current && !v.to.length && !v.subject.trim() && !v.body.trim() && !files.current) {
        saver.flush().then(() => ctx.api.del(`/api/mail/${draft.id}`)).catch(() => {});
      }
    };
  }, []);

  const attachPath = async (path) => {
    try { onChanged(await ctx.api.post(`/api/mail/drafts/${draft.id}/attach`, { path })); } catch (e) { ctx.toast(e.message); }
  };
  const attach = async () => {
    // An empty Documents folder looks like having no files at all, so start at Home then.
    const documents = await ctx.fs.list('/Documents').catch(() => []);
    const path = await ctx.pickFile({ folder: documents.length ? '/Documents' : '/', title: 'Attach a file' });
    if (path) await attachPath(path);
  };
  const [over, setOver] = useState(false);
  const dragOver = (e) => {
    if (!e.dataTransfer.types.includes(FILES_DRAG)) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'copy';
    setOver(true);
  };
  const drop = async (e) => {
    if (!e.dataTransfer.types.includes(FILES_DRAG)) return;
    e.preventDefault();
    e.stopPropagation();
    setOver(false);
    let items = [];
    try { items = JSON.parse(e.dataTransfer.getData(FILES_DRAG)); } catch { return; }
    const files = items.filter((f) => f.type !== 'dir');
    if (files.length < items.length) ctx.toast('Folders cannot be attached. Attach the files inside them.');
    for (const f of files) await attachPath(f.path);
  };
  const remove = async (a) => {
    try { onChanged(await ctx.api.del(`/api/mail/drafts/${draft.id}/attach/${a.id}`)); } catch (e) { ctx.toast(e.message); }
  };
  const send = async () => {
    if (busy) return;
    if (unknown.current) { ctx.toast(`“${unknown.current}” is not an account here. Pick a name from the list or remove it.`); return; }
    if (!latest.current.to.length) { ctx.toast('Add a recipient in “To” first.'); return; }
    if (!latest.current.subject.trim() && !(await ctx.confirm('This letter has no subject. Send it anyway?', { title: 'No subject', ok: 'Send' }))) return;
    setBusy(true);
    try {
      await saver.flush();
      done.current = true;
      await ctx.api.post(`/api/mail/drafts/${draft.id}/send`, payload());
      ctx.toast('Sent to ' + names(latest.current.to));
      onSent(draft.id);
    } catch (e) { done.current = false; ctx.toast(e.message); setBusy(false); }
  };
  const discard = async () => { await saver.flush(); done.current = true; onDiscard(draft.id, payload()); };

  return html`<form class=${cls('mail-compose', over && 'dropping')} onSubmit=${(e) => e.preventDefault()}
    onDragOver=${dragOver} onDrop=${drop} onDragLeave=${(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOver(false); }}
    onKeyDown=${(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); send(); } }}>
    <${Recipients} value=${to} users=${users} pending=${unknown} autoFocus=${!draft.to.length} onChange=${(v) => { setTo(v); change({ to: v }); }} />
    <div class="mail-field"><label for="mail-subject">Subject</label>
      <input id="mail-subject" class="input grow" type="text" maxlength="200" value=${subject} placeholder="What is it about?"
        onInput=${(e) => { setSubject(e.target.value); change({ subject: e.target.value }); }}
        onKeyDown=${(e) => { if ((e.key === 'Enter' || (e.key === 'Tab' && !e.shiftKey && area.current)) && !e.ctrlKey && !e.metaKey) { e.preventDefault(); area.current?.focus(); } }} /></div>
    <div class="mail-row">
      <${Segmented} value=${mode} onChange=${setMode} options=${[{ value: 'write', label: 'Write' }, { value: 'preview', label: 'Preview' }]} />
      <span class="muted small grow">Markdown works here</span><${SaveState} status=${saver.status} />
    </div>
    ${mode === 'write'
      ? html`<textarea ref=${area} class="input mail-text" aria-label="Message" placeholder="Message" value=${body}
          onInput=${(e) => { setBody(e.target.value); change({ body: e.target.value }); }}></textarea>`
      : html`<div class="mail-body mail-preview" dangerouslySetInnerHTML=${{ __html: safeBody(body) || '<p><em>Nothing to preview yet.</em></p>' }}></div>`}
    <${Attachments} ctx=${ctx} m=${draft} onRemove=${remove} />
    <div class="mail-row">
      <${Button} variant="primary" icon="send" disabled=${busy} onClick=${send} title="Send (Ctrl+Enter)">Send<//>
      <${Button} icon="paperclip" onClick=${attach}>Attach from Files<//>
      <span class="grow"></span>
      <${Button} variant="ghost" icon="trash-2" onClick=${discard}>Discard<//>
    </div>
  </form>`;
}

function Mail({ ctx }) {
  const [messages, setMessages] = useState(null);
  const [users, setUsers] = useState([]);
  const [folder, setFolder] = useState(ctx.args?.folder || 'inbox');
  const [selected, setSelected] = useState(ctx.args?.id || null);
  const [query, setQuery] = useState('');
  const listRef = useRef();

  const load = () => ctx.api.get('/api/mail').then(setMessages).catch((e) => ctx.toast(e.message));
  const put = (m) => setMessages((list) => (list?.some((x) => x.id === m.id) ? list.map((x) => (x.id === m.id ? m : x)) : [m, ...(list || [])]));
  const loadUsers = () => ctx.api.get('/api/users').then(setUsers).catch(() => {});

  useEffect(() => {
    load();
    loadUsers();
    ctx.on('mail', load);
  }, []);

  const unread = useMemo(() => (messages || []).filter((m) => m.folder === 'inbox' && !m.read).length, [messages]);
  useEffect(() => { ctx.setTitle(unread ? `Inbox (${unread})` : ''); }, [unread]);

  const inFolder = (m, f) => (f === 'starred' ? m.starred && m.folder !== 'trash' : m.folder === f);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (messages || []).filter((m) => (q
      ? (folder === 'trash' ? m.folder === 'trash' : m.folder !== 'trash')
        && [m.subject, m.body, m.from.displayName, m.from.username, ...m.to.flatMap((p) => [p.displayName, p.username]), ...m.attachments.map((a) => a.name)].join('\n').toLowerCase().includes(q)
      : inFolder(m, folder)));
  }, [messages, folder, query]);
  const current = messages?.find((m) => m.id === selected) || null;

  const patch = async (m, body) => {
    put({ ...m, ...(body.folder ? {} : body) });
    try { put(await ctx.api.patch(`/api/mail/${m.id}`, body)); } catch (e) { ctx.toast(e.message); load(); }
  };
  const open = (m) => {
    setSelected(m.id);
    if (!m.read) patch(m, { read: true });
    ctx.remember({ folder, id: m.id });
  };
  const close = (where = folder) => { setSelected(null); ctx.remember({ folder: where }); };
  const move = async (m, to, label) => {
    const i = shown.findIndex((x) => x.id === m.id);
    if (selected === m.id && i >= 0) {
      const next = shown[i + 1] || shown[i - 1];
      if (next && next.folder !== 'drafts' && to !== 'restore') open(next); else close();
    }
    await patch(m, { folder: to });
    if (label) ctx.toast(label, { action: 'Undo', onAction: () => patch(m, { folder: 'restore' }) });
  };
  const trash = (m) => move(m, 'trash', m.folder === 'drafts' ? 'Draft moved to Trash' : 'Moved to Trash');
  const purge = async (m) => {
    if (!(await ctx.confirm(`“${m.subject || '(no subject)'}” will be deleted for good.`, { title: 'Delete forever?', ok: 'Delete', danger: true }))) return;
    try { await ctx.api.del(`/api/mail/${m.id}`); if (selected === m.id) close(); load(); } catch (e) { ctx.toast(e.message); }
  };
  const emptyTrash = async () => {
    if (!(await ctx.confirm('Everything in the Trash will be deleted for good.', { title: 'Empty the trash?', ok: 'Empty trash', danger: true }))) return;
    try { await ctx.api.post('/api/mail/empty-trash'); close(); load(); } catch (e) { ctx.toast(e.message); }
  };
  const markAll = () => Promise.all(shown.filter((m) => !m.read).map((m) => patch(m, { read: true })));

  const compose = async (fields = {}) => {
    try {
      const m = await ctx.api.post('/api/mail/drafts', fields);
      loadUsers();
      put(m);
      setQuery('');
      setSelected(m.id);
      ctx.remember({ folder, id: m.id });
    } catch (e) { ctx.toast(e.message); }
  };
  const reply = (m, all) => {
    const own = m.from.id === ctx.user.id;
    let people = own ? m.to : [m.from];
    if (all) people = [...(own ? [] : [m.from]), ...m.to].filter((p) => p.id !== ctx.user.id);
    if (!people.length) people = [m.from];
    compose({ to: [...new Set(people.map((p) => p.username))], subject: prefixed('Re', m.subject), body: quote(m) });
  };
  const forward = (m) => compose({ subject: prefixed('Fwd', m.subject), body: forwarded(m), forwardOf: m.id });

  const startWith = (args) => {
    if (args?.to) compose({ to: [].concat(args.to), subject: args.subject || '', body: args.body || '' });
    else if (args?.id) {
      ctx.api.get('/api/mail').then((list) => {
        setMessages(list);
        const m = list.find((x) => x.id === args.id);
        if (!m) return;
        setFolder(args.folder === 'starred' && m.starred ? 'starred' : m.folder);
        setQuery('');
        setSelected(m.id);
        if (!m.read) patch(m, { read: true });
      });
    }
  };
  useEffect(() => { startWith(ctx.args); return ctx.onArgs(startWith); }, []);

  const pickFolder = (f) => { setFolder(f); setQuery(''); close(f); };
  const menu = (e, m) => ctx.contextMenu(e, [
    m.folder !== 'drafts' && { label: m.read ? 'Mark as unread' : 'Mark as read', icon: 'mail', onClick: () => patch(m, { read: !m.read }) },
    { label: m.starred ? 'Remove star' : 'Star', icon: 'star', onClick: () => patch(m, { starred: !m.starred }) },
    ['inbox', 'sent'].includes(m.folder) && { label: 'Archive', icon: 'archive', onClick: () => move(m, 'archive', 'Archived') },
    ['archive', 'trash'].includes(m.folder) && { label: 'Move back', icon: 'undo-2', onClick: () => move(m, 'restore') },
    'separator',
    m.folder === 'trash' ? { label: 'Delete forever', icon: 'trash-2', danger: true, onClick: () => purge(m) } : { label: 'Move to Trash', icon: 'trash-2', danger: true, onClick: () => trash(m) },
  ].filter(Boolean));

  const keys = (e) => {
    const i = shown.findIndex((m) => m.id === selected);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const next = shown[Math.max(0, Math.min(shown.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))];
      if (next) { open(next); listRef.current.querySelector(`[data-id="${next.id}"]`)?.focus(); }
    } else if (e.key === 'Delete' && i >= 0 && shown[i].folder !== 'trash') {
      e.preventDefault();
      // Keep the keyboard in the list, on the letter that took the deleted one's place.
      trash(shown[i]).then(() => setTimeout(() => listRef.current?.querySelector('.mail-item.active, .mail-item')?.focus(), 50));
    }
  };

  if (!messages) return html`<div class="app mail"><div class="pad muted">Fetching your mail…</div></div>`;
  const [emptyIcon, emptyTitle, emptyHint] = EMPTY[folder];
  const draft = current?.folder === 'drafts';

  return html`<div class=${cls('app mail', current && 'mail-reading')}>
    <div class="toolbar">
      <${Button} variant="primary" icon="pencil" onClick=${() => compose()}>Compose<//>
      <${SearchBox} value=${query} onInput=${setQuery} placeholder="Search mail" style="flex:1;max-width:320px;min-width:120px" />
      <span class="grow"></span>
      ${folder === 'trash' && shown.length > 0 && html`<${Button} variant="danger" small onClick=${emptyTrash}>Empty trash<//>`}
      ${shown.some((m) => !m.read) && html`<${Button} variant="ghost" small icon="check" class="mail-markall" title="Mark all read" onClick=${markAll}>Mark all read<//>`}
    </div>
    <div class="app-row">
      <${Sidebar}>${FOLDERS.map(([id, label, icon]) => html`<${SideItem} key=${id} icon=${icon} label=${label} title=${label} active=${folder === id && !query}
        count=${id === 'inbox' ? unread || undefined : id === 'drafts' ? messages.filter((m) => m.folder === 'drafts').length || undefined : undefined}
        onClick=${() => pickFolder(id)} />`)}<//>
      <div class="mail-list" ref=${listRef} onKeyDown=${keys} role="list" aria-label="Letters">
        ${query && html`<div class="mail-note muted small">${shown.length} result${shown.length === 1 ? '' : 's'} for “${query}” in ${folder === 'trash' ? 'the Trash' : 'all folders'}</div>`}
        ${!shown.length && (query
          ? html`<${EmptyState} icon="search" title="Nothing matches" hint="Search looks at people, subjects, text and file names." />`
          : html`<${EmptyState} icon=${emptyIcon} title=${emptyTitle} hint=${emptyHint} />`)}
        ${shown.map((m) => {
          const outgoing = m.home !== 'inbox';
          return html`<div role="listitem" tabindex="0" key=${m.id} data-id=${m.id} class=${cls('mail-item', !m.read && 'unread', selected === m.id && 'active')}
            onClick=${() => open(m)} onContextMenu=${(e) => menu(e, m)} onKeyDown=${(e) => { if (e.key === 'Enter') open(m); }}>
            <span class="mail-dot" title=${m.read ? '' : 'Unread'}></span>
            <div class="mail-item-main">
              <div class="mail-item-top"><span class="mail-who ellipsis">${m.folder === 'drafts' && html`<span class="mail-draft">Draft </span>`}${outgoing ? `To: ${names(m.to) || 'nobody yet'}` : m.from.displayName}</span>
                <span class="muted small">${stamp(m.createdAt)}</span></div>
              <div class="mail-item-top"><span class="mail-subject ellipsis">${m.subject || '(no subject)'}</span>
                ${m.attachments.length > 0 && html`<${Icon} name="paperclip" size=${12} />`}
                <button type="button" class=${cls('mail-star', m.starred && 'on')} aria-label=${m.starred ? 'Remove star' : 'Star'} aria-pressed=${m.starred}
                  onClick=${(e) => { e.stopPropagation(); patch(m, { starred: !m.starred }); }}><${Icon} name="star" size=${14} /></button></div>
              <div class="mail-snippet muted small ellipsis">${plain(m.body) || ' '}</div>
              ${query && html`<span class="chip">${m.folder}</span>`}
            </div>
          </div>`;
        })}
      </div>
      <div class="mail-reader">
        ${current && html`<div class="mail-back"><${Button} variant="ghost" small icon="arrow-left" onClick=${() => close()}>Back<//></div>`}
        ${!current && html`<${EmptyState} icon="mail" title="No letter open" hint="Pick one from the list, or press Compose." />`}
        ${draft && html`<${Composer} key=${current.id} ctx=${ctx} draft=${current} users=${users} onChanged=${put}
          onSent=${() => { close(); load(); }}
          onDiscard=${(mid, v) => {
            const blank = !v.to.length && !v.subject.trim() && !v.body.trim() && !current.attachments.length;
            close();
            if (blank) ctx.api.del(`/api/mail/${mid}`).then(load).catch(() => load());
            else trash(current);
          }} />`}
        ${current && !draft && html`<article class="mail-letter" key=${current.id}>
          <div class="mail-row mail-actions">
            ${current.from.id !== 'system' && current.folder !== 'trash' && html`
              <${Button} small icon="reply" onClick=${() => reply(current, false)}>Reply<//>
              <${Button} small icon="users" onClick=${() => reply(current, true)}>Reply all<//>`}
            <${Button} small icon="forward" onClick=${() => forward(current)}>Forward<//>
            <span class="grow"></span>
            <${IconButton} icon="mail" title="Mark as unread" onClick=${() => { patch(current, { read: false }); close(); }} />
            <${IconButton} icon="star" title=${current.starred ? 'Remove star' : 'Star'} active=${current.starred} onClick=${() => patch(current, { starred: !current.starred })} />
            ${['inbox', 'sent'].includes(current.folder) && html`<${IconButton} icon="archive" title="Archive" onClick=${() => move(current, 'archive', 'Archived')} />`}
            ${['archive', 'trash'].includes(current.folder) && html`<${Button} small icon="undo-2" onClick=${() => move(current, 'restore')}>Move back<//>`}
            ${current.folder === 'trash'
              ? html`<${Button} small variant="danger" icon="trash-2" onClick=${() => purge(current)}>Delete forever<//>`
              : html`<${IconButton} icon="trash-2" title="Move to Trash" onClick=${() => trash(current)} />`}
          </div>
          <h2>${current.subject || '(no subject)'}</h2>
          <div class="mail-meta">
            <${Avatar} p=${current.from} />
            <div class="grow"><div><strong>${current.from.displayName}</strong> <span class="muted">@${current.from.username}</span></div>
              <div class="muted small">to ${current.to.map((p) => (p.id === ctx.user.id ? 'me' : `${p.displayName} (@${p.username})`)).join(', ')}</div></div>
            <span class="muted small">${fmt.dateTime(current.createdAt)}</span>
          </div>
          <div class="mail-body" dangerouslySetInnerHTML=${{ __html: safeBody(current.body) }}></div>
          <${Attachments} ctx=${ctx} m=${current} />
        </article>`}
      </div>
    </div>
  </div>`;
}

export default function mount(el, ctx) {
  if (!document.getElementById('css-mail')) document.head.append(Object.assign(document.createElement('link'), { id: 'css-mail', rel: 'stylesheet', href: '/apps/mail/style.css' }));
  render(html`<${Mail} ctx=${ctx} />`, el);
  return () => render(null, el);
}
