// Chat: public rooms and direct messages between the accounts on this server.
import {
  html, render, useState, useEffect, useRef, useLayoutEffect, Button, IconButton, Icon, EmptyState, SearchBox, fmt, cls,
} from '@os/ui';
import { EmojiPicker, Message, Composer, Avatar } from './parts.js';
import { isPhone, isTouch } from '/core/device.js';

const upsert = (list, m) => (list.some((x) => x.id === m.id) ? list.map((x) => (x.id === m.id ? m : x)) : [...list, m]);
const dayName = (t) => {
  const d = fmt.iso(t);
  if (d === fmt.iso()) return 'Today';
  if (d === fmt.iso(Date.now() - 86_400_000)) return 'Yesterday';
  return fmt.date(t);
};
const highlight = (text, needle) => {
  const at = text.toLowerCase().indexOf(needle.toLowerCase());
  if (at < 0) return text.slice(0, 160);
  const from = Math.max(0, at - 50);
  return [from ? '…' : '', text.slice(from, at), html`<mark>${text.slice(at, at + needle.length)}</mark>`, text.slice(at + needle.length, at + 110)];
};

function Chat({ ctx }) {
  const me = ctx.user.id;
  const [data, setData] = useState(null); // {rooms, users}
  const [rid, setRid] = useState(ctx.args?.room || ctx.prefs.get('room', 'general'));
  const [chat, setChat] = useState(null); // {room, messages, more, limit, readAt}
  const [typing, setTyping] = useState({});
  const [reply, setReply] = useState(null);
  const [editing, setEditing] = useState(null);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState(null);
  const [picker, setPicker] = useState(null);
  const [flash, setFlash] = useState(null);
  const [below, setBelow] = useState(false);
  // A phone shows the conversation list or one conversation, never both.
  const [pane, setPane] = useState(() => (ctx.args?.room || ctx.args?.user ? 'convo' : 'list'));
  const root = useRef();
  const list = useRef();
  const stick = useRef(true);
  const lastSeen = useRef(null);
  const marked = useRef({});
  const want = useRef({ rid, limit: 200, around: null });
  const live = useRef({});
  live.current = { rid, chat, query, pane };

  const fail = (e) => ctx.toast(e.message);
  const looking = () => ctx.window.isFocused() && document.visibilityState === 'visible' && !document.body.classList.contains('locked') && !live.current.query
    && !(isPhone() && live.current.pane === 'list');

  const refresh = () => ctx.api.get('/api/chat').then(setData).catch(() => {});
  const soonTimer = useRef();
  const soon = () => { clearTimeout(soonTimer.current); soonTimer.current = setTimeout(refresh, 150); };

  const load = async () => {
    const { rid: room, limit, around } = want.current;
    try {
      const r = await ctx.api.get(`/api/chat/rooms/${room}/messages?limit=${limit}${around ? `&around=${around}` : ''}`);
      if (want.current.rid !== room) return;
      want.current.limit = r.limit;
      setChat((old) => ({ ...r, readAt: old?.room === room ? old.readAt : r.readAt }));
    } catch (e) {
      if (e.status === 404 && room !== 'general') go('general', null, false);
    }
  };

  const go = (room, around = null, show = true) => {
    if (show) { setPane('convo'); live.current.pane = 'convo'; }
    setQuery('');
    setPicker(null);
    if (room !== want.current.rid) {
      setReply(null);
      setEditing(null);
      setTyping({});
      setChat(null);
    }
    stick.current = !around;
    lastSeen.current = null;
    setBelow(false);
    want.current = { rid: room, limit: room === want.current.rid ? want.current.limit : 200, around };
    live.current.rid = room;
    setRid(room);
    ctx.prefs.set('room', room);
    ctx.remember({ room });
    setFlash(around);
    load();
  };

  const toList = () => { setPicker(null); setPane('list'); live.current.pane = 'list'; ctx.remember({}); };

  const openDm = async (userId) => {
    try {
      const r = await ctx.api.post('/api/chat/dm', { userId });
      await refresh();
      go(r.id);
    } catch (e) { fail(e); }
  };

  const markRead = () => {
    const c = live.current.chat;
    if (!c || c.room !== live.current.rid || !looking()) return;
    const last = c.messages.at(-1);
    if (!last || marked.current[c.room] >= last.createdAt) return;
    marked.current[c.room] = last.createdAt;
    ctx.api.post(`/api/chat/rooms/${c.room}/read`, { upTo: last.createdAt }).then(soon).catch(() => { delete marked.current[c.room]; });
  };

  useEffect(() => {
    refresh();
    load();
    ctx.on('chat', (ev) => {
      if (ev.kind === 'typing') {
        if (ev.room === live.current.rid) setTyping((t) => ({ ...t, [ev.user]: Date.now() + 4000 }));
        return;
      }
      if (ev.gone && ev.gone === live.current.rid) {
        ctx.toast(`#${ev.name} was deleted by the person who made it.`);
        setPane('list');
        go('general', null, false);
      }
      if (ev.message && ev.room === live.current.rid) {
        const watched = ev.kind === 'message' && looking() && stick.current;
        setChat((c) => {
          if (!c || c.room !== ev.room) return c;
          const unseen = c.messages.some((m) => m.createdAt > c.readAt && m.from !== me);
          return { ...c, messages: upsert(c.messages, ev.message), readAt: watched && !unseen ? ev.message.createdAt : c.readAt };
        });
        if (ev.kind === 'message') setTyping(({ [ev.message.from]: gone, ...rest }) => rest);
      }
      soon();
    });

    // Tell the server what is on screen (so it does not notify about it) and keep presence fresh.
    let told = null;
    let toldAt = 0;
    let polledAt = Date.now();
    const beat = setInterval(() => {
      const now = Date.now();
      const on = looking() ? live.current.rid : null;
      if (on !== told || (on && now - toldAt > 5000)) {
        told = on;
        toldAt = now;
        ctx.api.post('/api/chat/viewing', { room: on }).catch(() => { told = null; });
      }
      if (on) markRead();
      setTyping((t) => (Object.values(t).some((until) => until < now) ? Object.fromEntries(Object.entries(t).filter(([, until]) => until >= now)) : t));
      if (now - polledAt > 6000 && !document.body.classList.contains('locked')) { polledAt = now; refresh(); load(); } // presence, and anything missed while offline
    }, 1000);
    const args = (a) => {
      if (a?.room) go(a.room);
      else if (a?.user) openDm(a.user);
    };
    if (ctx.args?.user) openDm(ctx.args.user);
    const off = ctx.onArgs(args);
    return () => { off(); clearInterval(beat); ctx.api.post('/api/chat/viewing', { room: null }).catch(() => {}); };
  }, []);

  useEffect(markRead, [chat, query, pane]);

  useEffect(() => {
    if (!query.trim()) { setResults(null); return undefined; }
    const t = setTimeout(() => ctx.api.get(`/api/chat/search?q=${encodeURIComponent(query.trim())}`).then(setResults).catch(fail), 200);
    return () => clearTimeout(t);
  }, [query]);

  useLayoutEffect(() => {
    const el = list.current;
    if (!el || !chat || query) return;
    const last = chat.messages.at(-1);
    const arrived = lastSeen.current && last && last.id !== lastSeen.current;
    lastSeen.current = last?.id || null;
    if (flash) el.querySelector(`[data-mid="${CSS.escape(flash)}"]`)?.scrollIntoView({ block: 'center' });
    else if (stick.current || (arrived && last.from === me)) el.scrollTop = el.scrollHeight;
    else if (arrived) setBelow(true);
  }, [chat, flash, query, pane]);

  useEffect(() => {
    if (!flash) return undefined;
    const t = setTimeout(() => { setFlash(null); want.current.around = null; }, 1800);
    return () => clearTimeout(t);
  }, [flash]);

  // Stay at the bottom when the window or the writing box changes size.
  useEffect(() => {
    if (!list.current) return undefined;
    const watch = new ResizeObserver(() => { if (stick.current && list.current) list.current.scrollTop = list.current.scrollHeight; });
    watch.observe(list.current);
    return () => watch.disconnect();
  }, [!data, !query]);

  const rooms = data?.rooms || [];
  const people = new Map((data?.users || []).map((u) => [u.id, u]));
  const usernames = new Set((data?.users || []).map((u) => u.username.toLowerCase()));
  const current = rooms.find((r) => r.id === rid);
  const otherId = (r) => r.members.find((u) => u !== me);
  const nameOf = (r) => (!r ? '' : r.type === 'dm' ? people.get(otherId(r))?.displayName || 'Deleted account' : `#${r.name}`);
  const totalUnread = rooms.reduce((n, r) => n + r.unread, 0);
  const listing = isPhone() && pane === 'list'; // the title names a conversation only while one is on screen
  useEffect(() => { ctx.setTitle([!listing && current && nameOf(current), totalUnread && `(${totalUnread})`].filter(Boolean).join(' ')); }, [current?.id, data, totalUnread, listing]);

  const act = (promise) => promise.then((m) => setChat((c) => (c ? { ...c, messages: upsert(c.messages, m) } : c))).catch(fail);
  const base = () => `/api/chat/rooms/${live.current.rid}`;
  const react = (m, emoji) => { setPicker(null); act(ctx.api.post(`${base()}/messages/${m.id}/react`, { emoji })); };
  const remove = async (m) => {
    if (!(await ctx.confirm(`“${m.text.slice(0, 80)}” will be removed for everyone.`, { title: 'Delete message?', ok: 'Delete', danger: true }))) return;
    if (editing === m.id) setEditing(null);
    act(ctx.api.del(`${base()}/messages/${m.id}`));
  };
  const edit = (m) => { setReply(null); setEditing(m.id); };
  const startReply = (m) => { setEditing(null); setReply(m); };
  const send = async (text, editId) => {
    const room = live.current.rid;
    try {
      const url = `/api/chat/rooms/${room}/messages`;
      const m = editId ? await ctx.api.patch(`${url}/${editId}`, { text }) : await ctx.api.post(url, { text, replyTo: reply?.id });
      if (!editId) { setReply((now) => (now === reply ? null : now)); stick.current = true; }
      setChat((c) => (c && c.room === room ? { ...c, messages: upsert(c.messages, m) } : c));
      soon();
      return true;
    } catch (e) { fail(e); return false; }
  };
  const openPicker = (e, onPick) => {
    const box = root.current.getBoundingClientRect();
    const at = e.currentTarget.getBoundingClientRect();
    const x = Math.max(4, Math.min(at.left - box.left - 120, box.width - 296));
    const under = at.bottom - box.top + 4;
    const y = under + 260 > box.height ? Math.max(4, at.top - box.top - 264) : under;
    setPicker({ x, y, pick: (emoji) => { setPicker(null); onPick(emoji); } });
  };
  const menu = (e, m) => {
    const anchor = { currentTarget: e.currentTarget };
    ctx.contextMenu(e, [
      { label: 'Reply', icon: 'reply', onClick: () => startReply(m) },
      isTouch() && { label: 'Thumbs up 👍', icon: 'thumbs-up', onClick: () => react(m, '👍') },
      { label: 'Add reaction…', icon: 'smile', onClick: () => openPicker(anchor, (emoji) => react(m, emoji)) },
      { label: 'Copy text', icon: 'copy', onClick: () => navigator.clipboard.writeText(m.text).then(() => ctx.toast('Copied'), () => ctx.toast('The browser did not allow copying.')) },
      m.from === me && 'separator',
      m.from === me && { label: 'Edit', icon: 'pencil', onClick: () => edit(m) },
      m.from === me && { label: 'Delete', icon: 'trash-2', danger: true, onClick: () => remove(m) },
    ].filter(Boolean));
  };

  const newRoom = async () => {
    const name = await ctx.prompt('Room name', { title: 'New public room', ok: 'Create' });
    if (!name?.trim()) return;
    try {
      const r = await ctx.api.post('/api/chat/rooms', { name });
      await refresh();
      go(r.id);
    } catch (e) { fail(e); }
  };
  const follow = async (r) => {
    try {
      const { following } = await ctx.api.post(`/api/chat/rooms/${r.id}/follow`, { follow: !r.following });
      ctx.toast(following ? `You will be notified about new messages in ${nameOf(r)}.` : `Notifications off for ${nameOf(r)}.`);
      refresh();
    } catch (e) { fail(e); }
  };
  const removeRoom = async (r) => {
    if (!(await ctx.confirm(`#${r.name} and every message in it will be removed for everyone.`, { title: 'Delete this room?', ok: 'Delete room', danger: true }))) return;
    try {
      await ctx.api.del(`/api/chat/rooms/${r.id}`);
      if (live.current.rid === r.id) { go('general', null, false); setPane('list'); }
      refresh();
    } catch (e) { fail(e); }
  };
  const read = (r) => ctx.api.post(`/api/chat/rooms/${r.id}/read`, {}).then(refresh).catch(fail);
  const owns = (r) => r.type === 'room' && r.createdBy === me;
  const sideMenu = (e, r, user) => ctx.contextMenu(e, [
    { label: 'Open', icon: 'message-circle', onClick: () => (r ? go(r.id) : openDm(user.id)) },
    r?.unread > 0 && { label: 'Mark as read', icon: 'check', onClick: () => read(r) },
    r?.type === 'room' && { label: r.following ? 'Stop notifications' : 'Notify me', icon: r.following ? 'bell-off' : 'bell', onClick: () => follow(r) },
    r && owns(r) && 'separator',
    r && owns(r) && { label: 'Delete room', icon: 'trash-2', danger: true, onClick: () => removeRoom(r) },
  ].filter(Boolean));

  if (!data) return html`<div class="app chat"><div class="pad muted">Opening Chat…</div></div>`;

  const others = data.users.filter((u) => u.id !== me);
  const dmWith = (uid) => rooms.find((r) => r.type === 'dm' && r.members.includes(uid));
  const directs = [...others].sort((a, b) => (dmWith(b.id)?.lastAt || 0) - (dmWith(a.id)?.lastAt || 0) || b.online - a.online || a.displayName.localeCompare(b.displayName));
  const peer = current?.type === 'dm' ? people.get(otherId(current)) : null;
  const gone = current?.type === 'dm' && !peer; // the other account was deleted; search and old notifications still lead here
  const messages = chat?.room === rid ? chat.messages : null;
  const byId = new Map((messages || []).map((m) => [m.id, m]));
  const editingMessage = editing ? byId.get(editing) : null;
  const writers = Object.keys(typing).filter((u) => u !== me).map((u) => people.get(u)?.displayName).filter(Boolean);
  const onlineCount = data.users.filter((u) => u.online).length;

  const row = (key, active, unread, onClick, label, icon, onMenu) => html`<button type="button" key=${key} class=${cls('side-item chat-side', active && 'active', unread && 'unread')}
    onClick=${onClick} onContextMenu=${onMenu} title=${label}>${icon}<span class="grow ellipsis">${label}</span>${unread > 0 && html`<span class="badge" aria-label=${`${unread} unread`}>${unread > 99 ? '99+' : unread}</span>`}</button>`;

  let previous = null;
  return html`<div class=${cls('app chat', pane, query && 'searching')} ref=${root}>
    <div class="app-row">
      <nav class="sidebar">
        <${SearchBox} value=${query} onInput=${setQuery} placeholder="Search messages" />
        <div class="chat-side-head"><span class="side-title">Rooms</span><${IconButton} icon="plus" title="New room" size=${15} onClick=${newRoom} /></div>
        ${rooms.filter((r) => r.type === 'room').sort((a, b) => a.createdAt - b.createdAt).map((r) =>
          row(r.id, rid === r.id && !query, r.unread, () => go(r.id), r.name, html`<span class="chat-hash"><${Icon} name="hash" size=${15} /></span>`, (e) => sideMenu(e, r)))}
        <div class="chat-side-head"><span class="side-title">Direct messages</span></div>
        ${directs.map((u) => { const r = dmWith(u.id); return row(u.id, r && rid === r.id && !query, r?.unread || 0, () => (r ? go(r.id) : openDm(u.id)),
          u.displayName, html`<${Avatar} p=${u} size=${22} online=${u.online} />`, (e) => sideMenu(e, r, u)); })}
        ${!others.length && html`<div class="muted small chat-none">Nobody else has an account yet.</div>`}
      </nav>
      <div class="chat-main">
        ${query
          ? html`<div class="chat-header"><strong>Search results</strong></div>
            <div class="chat-results">
              ${results && !results.length && html`<${EmptyState} icon="search" title="Nothing found" hint=${`No message contains “${query.trim()}”.`} />`}
              ${(results || []).map((hit) => { const r = rooms.find((x) => x.id === hit.room); return html`<button type="button" class="list-item chat-hit" key=${hit.id} onClick=${() => go(hit.room, hit.id)}>
                <div class="grow"><div class="small muted">${nameOf(r)} · ${people.get(hit.from)?.displayName || 'Deleted account'} · ${fmt.dateTime(hit.createdAt)}</div>
                  <div class="chat-hit-text">${highlight(hit.text, query.trim())}</div></div></button>`; })}
            </div>`
          : html`
            <div class="chat-header">
              <${IconButton} icon="arrow-left" title="Back to conversations" class="chat-back" onClick=${toList} />
              ${peer ? html`<${Avatar} p=${peer} size=${28} online=${peer.online} />` : ''}
              <div class="grow chat-title"><strong>${nameOf(current)}</strong>
                <span class="muted small ellipsis">${gone ? 'This account was deleted' : peer ? `@${peer.username} · ${peer.online ? 'Online' : 'Offline'}`
                  : current ? `${current.topic ? `${current.topic} · ` : 'Public room · '}${onlineCount} online` : ''}</span></div>
              ${current?.type === 'room' && html`<${Button} small variant="ghost" icon=${current.following ? 'bell' : 'bell-off'} aria-pressed=${current.following}
                title=${current.following ? 'Stop notifications for this room' : 'Notify me about new messages'} onClick=${() => follow(current)}>${isPhone() ? '' : current.following ? 'Notifying' : 'Notify me'}<//>`}
              ${current && owns(current) && html`<${IconButton} icon="trash-2" title="Delete room" onClick=${() => removeRoom(current)} />`}
            </div>
            <div class="chat-scroll" ref=${list} onScroll=${(e) => {
              const el = e.target;
              stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
              if (stick.current && below) setBelow(false);
            }}>
              ${chat?.more && html`<div class="chat-more"><${Button} small onClick=${() => { stick.current = false; want.current.limit += 200; load(); }}>Show earlier messages<//></div>`}
              ${messages && !messages.length && html`<${EmptyState} icon="message-circle" title="No messages yet" hint=${peer ? `Say hello to ${peer.displayName}.` : 'Be the first to say something.'} />`}
              ${(messages || []).map((m) => {
                const newDay = !previous || fmt.iso(previous.createdAt) !== fmt.iso(m.createdAt);
                const fresh = m.createdAt > chat.readAt && m.from !== me && (!previous || previous.createdAt <= chat.readAt);
                const grouped = !newDay && !fresh && !m.replyTo && previous.from === m.from && m.createdAt - previous.createdAt < 5 * 60_000;
                previous = m;
                return html`
                  ${newDay && html`<div class="chat-day" key=${'day' + m.id}><span>${dayName(m.createdAt)}</span></div>`}
                  ${fresh && html`<div class="chat-new" key="new"><span>New</span></div>`}
                  <${Message} key=${m.id} m=${m} grouped=${grouped} me=${me} people=${people} usernames=${usernames}
                    quoted=${m.replyTo ? byId.get(m.replyTo) : null} flash=${flash === m.id} onReact=${react} onReply=${startReply}
                    onEdit=${edit} onDelete=${remove} onPicker=${openPicker} onMenu=${menu} onJump=${(mid) => { stick.current = false; setFlash(mid); }} />`;
              })}
            </div>
            ${below && html`<button type="button" class="chat-jump btn btn-primary btn-small" onClick=${() => { stick.current = true; setBelow(false); list.current.scrollTop = list.current.scrollHeight; }}><${Icon} name="arrow-down" size=${13} /> New messages</button>`}
            <div class="chat-typing muted small" aria-live="polite">${writers.length ? `${writers.join(', ')} ${writers.length > 1 ? 'are' : 'is'} typing…` : ''}</div>
            ${gone ? html`<div class="chat-composer muted small">A deleted account cannot get new messages.</div>` : html`<${Composer} key=${rid} ctx=${ctx} rid=${rid} label=${`Message ${nameOf(current)}`} editing=${editingMessage} people=${others}
              reply=${reply} replyName=${reply ? people.get(reply.from)?.displayName || 'Deleted account' : ''}
              onSend=${send} onTyping=${() => ctx.api.post(`${base()}/typing`).catch(() => {})}
              onCancelEdit=${() => setEditing(null)} onCancelReply=${() => setReply(null)} onPicker=${openPicker}
              onEditLast=${() => { const last = [...(messages || [])].reverse().find((m) => m.from === me && !m.deleted); if (last) edit(last); }} />`}`}
      </div>
    </div>
    ${picker && html`<${EmojiPicker} at=${picker} onPick=${picker.pick} onClose=${() => setPicker(null)} />`}
  </div>`;
}

export default function mount(el, ctx) {
  if (!document.getElementById('css-chat')) document.head.append(Object.assign(document.createElement('link'), { id: 'css-chat', rel: 'stylesheet', href: '/apps/chat/style.css' }));
  render(html`<${Chat} ctx=${ctx} />`, el);
  return () => render(null, el);
}
