/**
 * Mail between the accounts on this server. Every account has its own mailbox in u/<id>/mail.json and a
 * message is copied into each recipient's mailbox, so every route only ever reads the requester's own copies.
 * Attachments are snapshots of the file at the time it was attached, kept in u/<id>/mail-att/.
 */
import { id } from '../lib/util.js';

const MAX_RECIPIENTS = 50;
const MAX_ATTACHMENTS = 20;
const MAX_ATTACH_BYTES = 25 * 1024 * 1024;

const TEAM = { id: 'system', username: 'understory', displayName: 'Understory', color: '#7fb069' };
const WELCOME = `Hello, and welcome.

This is your mailbox. You can write to any account on this server.

- **Compose** starts a new letter. Type a name in *To* and pick it from the list.
- The message body understands **Markdown**: headings, lists, links and \`code\`.
- **Attach from Files** sends a copy of one of your files. The person who gets it can save it to their own Files.
- Drafts save themselves while you type.

Happy writing,
the Understory team`;

export default function ({ route, store, auth, vfs, events, system, hooks, sendBytes, HttpError }) {
  const box = (uid) => store.read(`u/${uid}/mail.json`, {});
  const save = (uid) => { store.write(`u/${uid}/mail.json`, box(uid)); events.emit(uid, 'mail', {}); };
  const blob = (uid, aid) => `u/${uid}/mail-att/${aid}`;
  const person = (u) => ({ id: u.id, username: u.username, displayName: u.displayName, color: u.color });

  function mine(uid, mid) {
    const all = box(uid);
    if (!Object.hasOwn(all, mid)) throw new HttpError(404, 'No such message.');
    return all[mid];
  }
  function draftOf(uid, mid) {
    const m = mine(uid, mid);
    if (m.folder !== 'drafts') throw new HttpError(409, 'That message is not a draft.');
    return m;
  }
  function attachment(m, aid) {
    const a = m.attachments.find((x) => x.id === aid);
    if (!a) throw new HttpError(404, 'No such attachment.');
    return a;
  }

  function edit(draft, b) {
    if (Array.isArray(b.to)) {
      const found = b.to.slice(0, MAX_RECIPIENTS).map((name) => auth.findByName(name)).filter(Boolean);
      draft.to = [...new Map(found.map((u) => [u.id, person(u)])).values()];
    }
    if (typeof b.subject === 'string') draft.subject = b.subject.slice(0, 200);
    if (typeof b.body === 'string') draft.body = b.body.slice(0, 200_000);
    draft.updatedAt = Date.now();
  }

  /** Copies attachment bytes into another mailbox (or the same one) under new ids. */
  const copyAttachments = (list, from, to) => list.map((a) => {
    const aid = id();
    store.writeBin(blob(to, aid), store.readBin(blob(from, a.id)));
    return { ...a, id: aid };
  });

  function erase(uid, m) {
    for (const a of m.attachments) store.remove(blob(uid, a.id));
    delete box(uid)[m.id];
  }

  route('GET', '/api/mail', (c) => Object.values(box(c.user.id)).sort((a, b) => (b.updatedAt || b.createdAt) - (a.updatedAt || a.createdAt)));

  route('POST', '/api/mail/drafts', async (c) => {
    const uid = c.user.id;
    const b = await c.json();
    const source = b.forwardOf ? mine(uid, String(b.forwardOf)) : null;
    const now = Date.now();
    const m = { id: id(), folder: 'drafts', home: 'drafts', from: person(c.user), to: [], subject: '', body: '', attachments: [], read: true, starred: false, createdAt: now, updatedAt: now };
    edit(m, b);
    if (source) m.attachments = copyAttachments(source.attachments, uid, uid);
    box(uid)[m.id] = m;
    save(uid);
    return m;
  });

  route('PUT', '/api/mail/drafts/:id', async (c) => {
    const b = await c.json();
    const m = mine(c.user.id, c.params.id);
    // A last autosave may land just after the draft was put in the trash; keep the words.
    if (m.folder !== 'drafts' && !(m.folder === 'trash' && m.home === 'drafts')) throw new HttpError(409, 'That message is not a draft.');
    // Saves sent while a page unloads can arrive out of order; an older one must not win.
    if (typeof b.rev === 'number') {
      if (b.rev < (m.rev || 0)) return m;
      m.rev = b.rev;
    }
    edit(m, b);
    save(c.user.id);
    return m;
  });

  route('POST', '/api/mail/drafts/:id/attach', async (c) => {
    const uid = c.user.id;
    const { path } = await c.json();
    const m = draftOf(uid, c.params.id);
    if (typeof path !== 'string') throw new HttpError(400, 'Choose a file.');
    const { node, data } = vfs.read(uid, path);
    if (m.attachments.length >= MAX_ATTACHMENTS) throw new HttpError(400, `At most ${MAX_ATTACHMENTS} attachments.`);
    const total = m.attachments.reduce((sum, a) => sum + a.size, data.length);
    if (total > MAX_ATTACH_BYTES) throw new HttpError(413, 'Attachments can be 25 MB together.');
    const a = { id: id(), name: node.name, size: data.length, mime: node.mime };
    store.writeBin(blob(uid, a.id), data);
    m.attachments.push(a);
    m.updatedAt = Date.now();
    save(uid);
    return m;
  });

  route('DELETE', '/api/mail/drafts/:id/attach/:att', (c) => {
    const uid = c.user.id;
    const m = draftOf(uid, c.params.id);
    const a = attachment(m, c.params.att);
    store.remove(blob(uid, a.id));
    m.attachments = m.attachments.filter((x) => x.id !== a.id);
    save(uid);
    return m;
  });

  route('POST', '/api/mail/drafts/:id/send', async (c) => {
    const uid = c.user.id;
    const b = await c.json();
    const m = draftOf(uid, c.params.id);
    edit(m, b);
    const recipients = m.to.map((p) => auth.findByName(p.username)).filter(Boolean);
    if (!recipients.length) throw new HttpError(400, 'Add at least one recipient.');
    const now = Date.now();
    const from = person(c.user);
    const to = recipients.map(person);
    for (const r of recipients) {
      const copy = {
        id: id(), folder: 'inbox', home: 'inbox', from, to, subject: m.subject, body: m.body,
        attachments: copyAttachments(m.attachments, uid, r.id), read: false, starred: false, createdAt: now,
      };
      box(r.id)[copy.id] = copy;
      save(r.id);
      system.notify(r.id, { title: `New mail from ${from.displayName}`, body: m.subject || '(no subject)', app: 'mail', args: { id: copy.id } });
    }
    Object.assign(m, { folder: 'sent', home: 'sent', from, to, createdAt: now, updatedAt: now });
    save(uid);
    return m;
  });

  /** read, starred, and folder: 'archive' | 'trash' | 'restore' */
  route('PATCH', '/api/mail/:id', async (c) => {
    const b = await c.json();
    const m = mine(c.user.id, c.params.id);
    if (typeof b.read === 'boolean') m.read = b.read;
    if (typeof b.starred === 'boolean') m.starred = b.starred;
    if (b.folder !== undefined) {
      if (!['archive', 'trash', 'restore'].includes(b.folder) || (b.folder === 'archive' && m.folder === 'drafts')) throw new HttpError(400, 'It cannot be moved there.');
      if (b.folder === 'restore') {
        m.folder = m.folder === 'trash' ? m.prev || m.home : m.home;
        delete m.prev;
      } else if (m.folder !== b.folder) {
        m.prev = m.folder;
        m.folder = b.folder;
      }
    }
    save(c.user.id);
    return m;
  });

  route('DELETE', '/api/mail/:id', (c) => {
    const m = mine(c.user.id, c.params.id);
    if (!['drafts', 'trash'].includes(m.folder)) throw new HttpError(409, 'Move it to the trash first.');
    erase(c.user.id, m);
    save(c.user.id);
    return { ok: true };
  });

  route('POST', '/api/mail/empty-trash', (c) => {
    for (const m of Object.values(box(c.user.id))) if (m.folder === 'trash') erase(c.user.id, m);
    save(c.user.id);
    return { ok: true };
  });

  route('GET', '/api/mail/:id/att/:att', (c) => {
    const a = attachment(mine(c.user.id, c.params.id), c.params.att);
    sendBytes(c, a, store.readBin(blob(c.user.id, a.id)), c.query.get('download') === '1');
  });

  route('POST', '/api/mail/:id/att/:att/save', async (c) => {
    const uid = c.user.id;
    const { folder } = await c.json();
    const a = attachment(mine(uid, c.params.id), c.params.att);
    const dir = vfs.mkdir(uid, typeof folder === 'string' && folder ? folder : '/Downloads', { recursive: true });
    const name = vfs.uniqueName(uid, dir.id, a.name);
    return vfs.write(uid, `${dir.path}/${name}`, store.readBin(blob(uid, a.id)), { overwrite: false });
  });

  // Settings > Your data > Export: every letter in your mailbox, with its attachments.
  (hooks.export ||= []).push((user) => {
    const files = [];
    const who = (p) => `${p.displayName} (@${p.username})`;
    const letters = Object.values(box(user.id)).sort((a, b) => a.createdAt - b.createdAt).map((m) => ({
      folder: m.folder, date: new Date(m.createdAt).toISOString(), from: who(m.from), to: m.to.map(who), subject: m.subject, body: m.body,
      read: m.read, starred: m.starred,
      attachments: m.attachments.map((a, i) => {
        const name = `mail/attachments/${m.id}/${i + 1}-${a.name}`;
        files.push({ name, data: store.readBin(blob(user.id, a.id)) });
        return name;
      }),
    }));
    return [{ name: 'mail/letters.json', data: Buffer.from(JSON.stringify(letters, null, 2)) }, ...files];
  });

  hooks.register.push((user) => {
    const m = { id: id(), folder: 'inbox', home: 'inbox', from: TEAM, to: [person(user)], subject: 'Welcome to Understory Mail', body: WELCOME, attachments: [], read: false, starred: false, createdAt: Date.now() };
    box(user.id)[m.id] = m;
    save(user.id);
  });
}
