/**
 * Chat between the accounts on this server. Public rooms are open to every signed-in user; a direct message
 * belongs to its two members only. Every route that touches a conversation goes through room(), so nobody
 * else can read it, write to it or even learn that it exists.
 */
import { id } from '../lib/util.js';

const MAX_TEXT = 4000;
const MAX_KEPT = 5000;
const EMOJI = /\p{Extended_Pictographic}|\p{Regional_Indicator}/u;

export default function ({ route, store, auth, events, system, hooks, HttpError }) {
  const rooms = () => store.read('shared/chat/rooms.json', () => ({
    general: { id: 'general', type: 'room', name: 'general', topic: 'Everyone on this server', members: [], createdBy: null, createdAt: 0 },
  }));
  const saveRooms = () => store.write('shared/chat/rooms.json', rooms());
  const log = (rid) => store.read(`shared/chat/messages/${rid}.json`, []);
  const saveLog = (rid) => store.write(`shared/chat/messages/${rid}.json`, log(rid));
  const state = (uid) => store.read(`u/${uid}/chat.json`, { read: {}, told: {} });
  const saveState = (uid) => store.write(`u/${uid}/chat.json`, state(uid));
  const userOf = (uid) => (Object.hasOwn(auth.users(), uid) ? auth.users()[uid] : null);

  const allowed = (r, uid) => r.type === 'room' || r.members.includes(uid);
  function room(c, rid = c.params.id) {
    const r = Object.hasOwn(rooms(), rid) ? rooms()[rid] : null;
    if (!r || !allowed(r, c.user.id)) throw new HttpError(404, 'No such conversation.');
    return r;
  }
  function message(r, mid) {
    const m = log(r.id).find((x) => x.id === mid);
    if (!m || m.deleted) throw new HttpError(404, 'That message is gone.');
    return m;
  }
  function own(c, r) {
    const m = message(r, c.params.mid);
    if (m.from !== c.user.id) throw new HttpError(403, 'Only the author can change a message.');
    return m;
  }
  const textOf = (v) => {
    const text = typeof v === 'string' ? v.replace(/\r\n/g, '\n').trim() : '';
    if (!text) throw new HttpError(400, 'Write something first.');
    if (text.length > MAX_TEXT) throw new HttpError(400, `A message can be ${MAX_TEXT} characters long.`);
    return text;
  };

  const audience = (r) => (r.type === 'dm' ? r.members : Object.keys(auth.users()));
  const broadcast = (r, data, except) => {
    for (const uid of audience(r)) if (uid !== except) events.emit(uid, 'chat', { room: r.id, ...data });
  };

  // Which conversation each open page is looking at right now, so nobody is notified about what is on screen.
  const viewing = new Map();
  const looking = (uid, rid) => [...viewing.values()].some((v) => v.uid === uid && v.room === rid && Date.now() - v.at < 12_000);

  function announce(r, from, m) {
    const to = new Set(r.members);
    const mentioned = new Set();
    if (r.type === 'room') {
      for (const [, name] of m.text.matchAll(/@([A-Za-z0-9._-]{2,24})/g)) {
        const u = auth.findByName(name.replace(/\.+$/, ''));
        if (u) { to.add(u.id); mentioned.add(u.id); }
      }
    }
    for (const uid of to) {
      if (uid === from.id || !userOf(uid) || looking(uid, r.id)) continue;
      const s = state(uid);
      // One notification per unread burst, not one per line. Being named is always worth telling.
      if (!mentioned.has(uid) && Date.now() - (s.told[r.id] || 0) < 60_000) continue;
      s.told[r.id] = Date.now();
      saveState(uid);
      system.notify(uid, {
        title: r.type === 'dm' ? `Message from ${from.displayName}` : `${from.displayName} ${mentioned.has(uid) ? 'mentioned you ' : ''}in #${r.name}`,
        body: m.text.slice(0, 140), app: 'chat', args: { room: r.id },
      });
    }
  }

  route('GET', '/api/chat', (c) => {
    const uid = c.user.id;
    const s = state(uid);
    const online = events.online();
    const list = Object.values(rooms()).filter((r) => allowed(r, uid)).map((r) => {
      const messages = log(r.id);
      const since = s.read[r.id] ?? c.user.createdAt;
      const last = [...messages].reverse().find((m) => !m.deleted);
      // A conversation with a deleted account has no row to open, so it must not count as unread.
      const orphan = r.type === 'dm' && !r.members.every(userOf);
      return {
        ...r,
        following: r.members.includes(uid),
        unread: orphan ? 0 : messages.filter((m) => m.createdAt > since && m.from !== uid && !m.deleted).length,
        lastAt: last?.createdAt || 0,
        last: last ? last.text.slice(0, 80) : '',
      };
    });
    const users = Object.values(auth.users()).map((u) => ({ id: u.id, username: u.username, displayName: u.displayName, color: u.color, online: online.has(u.id) }));
    return { rooms: list, users };
  });

  route('POST', '/api/chat/rooms', async (c) => {
    const b = await c.json();
    const name = String(b.name ?? '').replace(/[\x00-\x1f]/g, '').replace(/^#+/, '').trim().replace(/\s+/g, '-').slice(0, 32);
    if (!name) throw new HttpError(400, 'Give the room a name.');
    if (Object.values(rooms()).some((r) => r.type === 'room' && r.name.toLowerCase() === name.toLowerCase())) throw new HttpError(409, `There is already a room called #${name}.`);
    const r = { id: id(), type: 'room', name, topic: String(b.topic ?? '').trim().slice(0, 120), members: [c.user.id], createdBy: c.user.id, createdAt: Date.now() };
    rooms()[r.id] = r;
    saveRooms();
    broadcast(r, { kind: 'room' });
    return r;
  });

  route('DELETE', '/api/chat/rooms/:id', (c) => {
    const r = room(c);
    if (r.type !== 'room' || r.createdBy !== c.user.id) throw new HttpError(403, 'Only the person who made a room can delete it.');
    // Anyone can be the demo, so it must not be a way to wipe what other people wrote, or the demo's own room.
    if (c.user.username.toLowerCase() === 'demo' && (r.id.startsWith('demo-') || log(r.id).some((m) => m.from !== c.user.id && !m.deleted))) {
      throw new HttpError(403, 'The demo account cannot delete this room.');
    }
    delete rooms()[r.id];
    saveRooms();
    store.remove(`shared/chat/messages/${r.id}.json`);
    broadcast(r, { kind: 'room', gone: r.id, name: r.name }, c.user.id);
    return { ok: true };
  });

  route('POST', '/api/chat/dm', async (c) => {
    const { userId } = await c.json();
    const other = userOf(String(userId)) || auth.findByName(userId);
    if (!other) throw new HttpError(404, 'No such person.');
    if (other.id === c.user.id) throw new HttpError(400, 'That is you.');
    const members = [c.user.id, other.id].sort();
    const rid = `dm-${members.join('-')}`;
    if (!rooms()[rid]) {
      rooms()[rid] = { id: rid, type: 'dm', name: '', members, createdAt: Date.now() };
      saveRooms();
    }
    return rooms()[rid];
  });

  route('POST', '/api/chat/rooms/:id/follow', async (c) => {
    const r = room(c);
    const { follow } = await c.json();
    if (r.type !== 'room') throw new HttpError(400, 'Direct messages always notify.');
    r.members = r.members.filter((u) => u !== c.user.id);
    if (follow) r.members.push(c.user.id);
    saveRooms();
    return { following: !!follow };
  });

  route('GET', '/api/chat/rooms/:id/messages', (c) => {
    const r = room(c);
    const all = log(r.id);
    let limit = Math.min(MAX_KEPT, Math.max(1, Number(c.query.get('limit')) || 200));
    const around = all.findIndex((m) => m.id === c.query.get('around'));
    if (around >= 0) limit = Math.max(limit, all.length - around + 20);
    return { room: r.id, messages: all.slice(-limit), more: all.length > limit, limit, readAt: state(c.user.id).read[r.id] ?? c.user.createdAt };
  });

  route('POST', '/api/chat/rooms/:id/messages', async (c) => {
    const b = await c.json();
    const r = room(c);
    if (r.type === 'dm' && !r.members.every(userOf)) throw new HttpError(410, 'That account was deleted.');
    const m = { id: id(), from: c.user.id, text: textOf(b.text), createdAt: Date.now(), reactions: {} };
    if (b.replyTo) m.replyTo = message(r, String(b.replyTo)).id;
    const messages = log(r.id);
    messages.push(m);
    if (messages.length > MAX_KEPT) messages.splice(0, messages.length - MAX_KEPT);
    saveLog(r.id);
    if (r.type === 'room' && !r.members.includes(c.user.id)) { r.members.push(c.user.id); saveRooms(); }
    broadcast(r, { kind: 'message', message: m });
    announce(r, c.user, m);
    return m;
  });

  route('PATCH', '/api/chat/rooms/:id/messages/:mid', async (c) => {
    const b = await c.json();
    const r = room(c);
    const m = own(c, r);
    m.text = textOf(b.text);
    m.editedAt = Date.now();
    saveLog(r.id);
    broadcast(r, { kind: 'update', message: m });
    return m;
  });

  route('DELETE', '/api/chat/rooms/:id/messages/:mid', (c) => {
    const r = room(c);
    const m = own(c, r);
    Object.assign(m, { deleted: true, text: '', reactions: {} });
    saveLog(r.id);
    broadcast(r, { kind: 'update', message: m });
    return m;
  });

  route('POST', '/api/chat/rooms/:id/messages/:mid/react', async (c) => {
    const { emoji } = await c.json();
    const r = room(c);
    const m = message(r, c.params.mid);
    if (typeof emoji !== 'string' || emoji.length > 16 || !EMOJI.test(emoji)) throw new HttpError(400, 'React with an emoji.');
    const who = Object.hasOwn(m.reactions, emoji) ? m.reactions[emoji] : [];
    const next = who.includes(c.user.id) ? who.filter((u) => u !== c.user.id) : [...who, c.user.id];
    if (next.length) m.reactions[emoji] = next;
    else delete m.reactions[emoji];
    if (Object.keys(m.reactions).length > 24) throw new HttpError(400, 'That message has enough reactions.');
    saveLog(r.id);
    broadcast(r, { kind: 'update', message: m });
    return m;
  });

  route('POST', '/api/chat/rooms/:id/typing', (c) => {
    broadcast(room(c), { kind: 'typing', user: c.user.id }, c.user.id);
    return { ok: true };
  });

  route('POST', '/api/chat/rooms/:id/read', async (c) => {
    const { upTo } = await c.json();
    const r = room(c);
    const s = state(c.user.id);
    s.read[r.id] = Math.max(s.read[r.id] || 0, Math.min(Number(upTo) || Date.now(), Date.now()));
    delete s.told[r.id];
    saveState(c.user.id);
    events.emit(c.user.id, 'chat', { kind: 'read', room: r.id }, { exceptClient: c.meta.clientId });
    return { ok: true };
  });

  route('POST', '/api/chat/viewing', async (c) => {
    const { room: rid } = await c.json();
    const key = `${c.user.id}:${c.meta.clientId || c.key}`; // a borrowed client id must not touch another's entry
    if (rid) viewing.set(key, { uid: c.user.id, room: room(c, String(rid)).id, at: Date.now() });
    else viewing.delete(key);
    return { ok: true };
  });

  route('GET', '/api/chat/search', (c) => {
    const needle = String(c.query.get('q') || '').trim().toLowerCase();
    if (!needle) return [];
    const found = [];
    for (const r of Object.values(rooms())) {
      if (!allowed(r, c.user.id)) continue;
      for (const m of log(r.id)) if (!m.deleted && m.text.toLowerCase().includes(needle)) found.push({ room: r.id, id: m.id, from: m.from, text: m.text, createdAt: m.createdAt });
    }
    return found.sort((a, b) => b.createdAt - a.createdAt).slice(0, 60);
  });

  // Settings > Your data > Export: both sides of your direct messages, and what you wrote in rooms.
  (hooks.export ||= []).push((user) => {
    const name = (uid) => userOf(uid)?.username || 'deleted account';
    const conversations = Object.values(rooms()).filter((r) => allowed(r, user.id)).map((r) => ({
      conversation: r.type === 'dm' ? `Direct messages with ${name(r.members.find((u) => u !== user.id))}` : `#${r.name}`,
      messages: log(r.id).filter((m) => !m.deleted && (r.type === 'dm' || m.from === user.id))
        .map((m) => ({ from: name(m.from), sentAt: new Date(m.createdAt).toISOString(), text: m.text })),
    })).filter((x) => x.messages.length);
    return [{ name: 'chat/messages.json', data: Buffer.from(JSON.stringify(conversations, null, 2)) }];
  });

  // Everyone's list of people and rooms changes when an account appears.
  hooks.register.push((user) => {
    for (const uid of Object.keys(auth.users())) if (uid !== user.id) events.emit(uid, 'chat', { kind: 'room' });
  });
}
