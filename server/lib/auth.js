import crypto from 'node:crypto';
import { HttpError, id, parseCookies } from './util.js';

const COOKIE = 'us_sid';
const MAX_AGE = 60 * 60 * 24 * 30;
const COLORS = ['#7fb069', '#e8a33d', '#c0567a', '#4e9fbf', '#cc7a52', '#8f7cc9'];
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const hashPassword = (pw, salt) => crypto.scryptSync(pw, salt, 32).toString('hex');

export class Auth {
  constructor(store) {
    this.store = store;
    this.failures = new Map();
  }

  users() { return this.store.read('users.json', {}); }
  sessions() { return this.store.read('sessions.json', {}); }
  saveUsers() { this.store.write('users.json', this.users()); }
  saveSessions() { this.store.write('sessions.json', this.sessions()); }

  public(u) {
    return { id: u.id, username: u.username, displayName: u.displayName, color: u.color, createdAt: u.createdAt };
  }

  findByName(username) {
    const key = String(username || '').toLowerCase();
    return Object.values(this.users()).find((u) => u.username.toLowerCase() === key);
  }

  register({ username, password, displayName }) {
    username = String(username || '').trim();
    if (!/^[A-Za-z0-9._-]{2,24}$/.test(username)) throw new HttpError(400, 'Username: 2–24 letters, numbers, dot, dash or underscore.');
    if (String(password || '').length < 4) throw new HttpError(400, 'Password needs at least 4 characters.');
    // The welcome letter is signed "understory": whoever held that name would receive the replies to it.
    if (this.findByName(username) || username.toLowerCase() === 'understory') throw new HttpError(409, 'That username is already taken.');
    const salt = crypto.randomBytes(16).toString('hex');
    const user = {
      id: id(8).replace(/[^A-Za-z0-9]/g, 'x'),
      username,
      displayName: String(displayName || username).trim().slice(0, 40) || username,
      color: COLORS[Object.keys(this.users()).length % COLORS.length],
      salt,
      hash: hashPassword(String(password), salt),
      createdAt: Date.now(),
    };
    this.users()[user.id] = user;
    this.saveUsers();
    return user;
  }

  checkPassword(user, password) {
    const a = Buffer.from(hashPassword(String(password || ''), user.salt), 'hex');
    return crypto.timingSafeEqual(a, Buffer.from(user.hash, 'hex'));
  }

  /** The caller checks the current password first. */
  setPassword(user, password) {
    user.salt = crypto.randomBytes(16).toString('hex');
    user.hash = hashPassword(String(password), user.salt);
    this.saveUsers();
  }

  /** Forgets the user record. The caller ends the sessions and removes the data. */
  removeUser(userId) {
    delete this.users()[userId];
    this.saveUsers();
  }

  /** Throws 429 after 10 wrong passwords for one key within 5 minutes. */
  guard(key, ok) {
    const now = Date.now();
    const list = (this.failures.get(key) || []).filter((t) => now - t < 5 * 60_000);
    if (list.length >= 10) throw new HttpError(429, 'Too many wrong passwords. Wait a few minutes.');
    if (!ok()) {
      list.push(now);
      this.failures.set(key, list);
      return false;
    }
    this.failures.delete(key);
    return true;
  }

  /** guard() for a user's password. The demo's is public, so limiting it would only let one visitor shut out the rest. */
  attempt(key, username, ok) {
    return String(username || '').toLowerCase() === 'demo' ? ok() : this.guard(key, ok);
  }

  login({ username, password }) {
    const user = this.findByName(username);
    const ok = this.attempt('login:' + String(username || '').toLowerCase().slice(0, 64), username, () => !!user && this.checkPassword(user, password));
    if (!ok) throw new HttpError(401, 'Wrong username or password.');
    return user;
  }

  startSession(user, req, res) {
    const token = crypto.randomBytes(32).toString('base64url');
    this.sessions()[sha(token)] = {
      sid: id(6), userId: user.id, createdAt: Date.now(), lastSeen: Date.now(), locked: false,
      agent: String(req.headers['user-agent'] || '').slice(0, 160),
    };
    this.saveSessions();
    res.setHeader('Set-Cookie', `${COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${MAX_AGE}`);
  }

  /** Returns { key, session, user } for the request cookie, or null. */
  fromRequest(req) {
    const token = parseCookies(req.headers.cookie)[COOKIE];
    if (!token) return null;
    const key = sha(token);
    const session = this.sessions()[key];
    if (!session) return null;
    // The cookie's own lifetime only binds the browser; a copied token must die on the server too.
    if (Date.now() - session.lastSeen > MAX_AGE * 1000) { this.endSession(key); return null; }
    const user = this.users()[session.userId];
    if (!user) return null;
    if (Date.now() - session.lastSeen > 60_000) {
      session.lastSeen = Date.now();
      this.saveSessions();
    }
    return { key, session, user };
  }

  endSession(key, res) {
    delete this.sessions()[key];
    this.saveSessions();
    res?.setHeader('Set-Cookie', `${COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`);
  }

  setLocked(key, locked) {
    this.sessions()[key].locked = locked;
    this.saveSessions();
  }

  sessionsFor(userId) {
    return Object.entries(this.sessions()).filter(([, s]) => s.userId === userId).map(([key, s]) => ({ key, ...s }));
  }
}
