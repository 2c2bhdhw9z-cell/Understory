// Pure helpers for Contacts: initials, birthdays, vCard reading and writing, duplicates and merging.
export const PALETTE = ['#4f7f40', '#2f6f8f', '#9a6512', '#9b3d62', '#6b4c99', '#a0522f', '#257567', '#74671f'];
export const FIELDS = ['name', 'email', 'phone', 'org', 'birthday', 'address', 'notes', 'account'];

export const colorFor = (c) => c.color || PALETTE[[...String(c.name || c.email || '?')].reduce((n, ch) => (n * 31 + ch.codePointAt(0)) >>> 0, 7) % PALETTE.length];
export function initials(name) {
  const words = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!words.length) return '?';
  const first = [...words[0]][0];
  return (words.length > 1 ? first + [...words[words.length - 1]][0] : first).toUpperCase();
}
export const isBlank = (c) => !FIELDS.some((k) => String(c[k] || '').trim()) && !(c.tags || []).length && !c.favorite;

const pad = (n) => String(n).padStart(2, '0');
export const isoDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export function parseBirthday(value) {
  const m = /^(\d{4}|-)-(\d\d)-(\d\d)$/.exec(String(value || ''));
  if (!m) return null;
  const y = m[1] === '-' ? null : Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > new Date(2000, month, 0).getDate()) return null;
  return { y, m: month, d: day };
}
/** The date a birthday is kept on in `year` (29 February falls back to the 28th). */
const inYear = (b, year) => new Date(year, b.m - 1, Math.min(b.d, new Date(year, b.m, 0).getDate()), 9, 0, 0, 0);

export function nextBirthday(value, now = new Date()) {
  const b = parseBirthday(value);
  if (!b) return null;
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  let when = inYear(b, today.getFullYear());
  if (isoDate(when) < isoDate(today)) when = inYear(b, today.getFullYear() + 1);
  const days = Math.round((new Date(when.getFullYear(), when.getMonth(), when.getDate()) - today) / 86400000);
  const age = b.y >= 1900 && when.getFullYear() > b.y ? when.getFullYear() - b.y : null; // a year typed as "90" is not 1,900 years old
  return { date: isoDate(when), days, age };
}
/**
 * When the yearly reminder next rings: 09:00 on the next birthday. A birthday that is today with 09:00 already gone
 * rings at once, unless `held` (the time the server has for it) shows today's ring is still pending or already done.
 */
export function reminderAt(value, now = new Date(), held = null) {
  const b = parseBirthday(value);
  if (!b) return null;
  const when = inYear(b, now.getFullYear());
  if (when > now) return when.getTime();
  const next = inYear(b, now.getFullYear() + 1).getTime();
  if (isoDate(when) !== isoDate(now)) return next;
  const had = held ? new Date(held) : null;
  if (!had || had.getMonth() !== now.getMonth() || had.getDate() !== now.getDate()) return now.getTime();
  return had.getFullYear() === now.getFullYear() ? held : next;
}
export function birthdayText(value) {
  const b = parseBirthday(value);
  if (!b) return '';
  const text = new Date(2000, b.m - 1, b.d).toLocaleDateString([], { day: 'numeric', month: 'long' });
  return b.y ? `${text} ${b.y}` : text;
}
export const daysText = (days) => (days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : `in ${days} days`);

// ---------------------------------------------------------------- vCard

const unescape = (s) => s.replace(/\\(.)/g, (m, c) => (c === 'n' || c === 'N' ? '\n' : c));
const escape = (s) => String(s || '').replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/[,;]/g, (c) => '\\' + c);
function splitOn(value, sep) {
  const out = [''];
  for (let i = 0; i < value.length; i++) {
    if (value[i] === '\\' && i + 1 < value.length) out[out.length - 1] += value[i] + value[++i];
    else if (value[i] === sep) out.push('');
    else out[out.length - 1] += value[i];
  }
  return out.map(unescape);
}
function quotedPrintable(value, charset) {
  const bytes = [];
  for (let i = 0; i < value.length; i++) {
    const hex = value[i] === '=' && /^[0-9a-f]{2}/i.exec(value.slice(i + 1, i + 3));
    if (hex) { bytes.push(parseInt(hex[0], 16)); i += 2; } else bytes.push(...new TextEncoder().encode(value[i]));
  }
  try { return new TextDecoder(charset || 'utf-8').decode(new Uint8Array(bytes)); } catch { return new TextDecoder().decode(new Uint8Array(bytes)); }
}
function readBirthday(value) {
  let m = /^(\d{4})-?(\d\d)-?(\d\d)/.exec(value);
  const out = m ? `${m[1]}-${m[2]}-${m[3]}` : (m = /^--(\d\d)-?(\d\d)/.exec(value)) ? `--${m[1]}-${m[2]}` : '';
  return parseBirthday(out) ? out : '';
}

export function parseVCards(text) {
  const raw = String(text).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').replace(/\n[ \t]/g, '').split('\n');
  const lines = [];
  for (let i = 0; i < raw.length; i++) {
    let line = raw[i];
    if (/ENCODING=QUOTED-PRINTABLE/i.test(line)) while (line.endsWith('=') && i + 1 < raw.length) line = line.slice(0, -1) + raw[++i];
    lines.push(line);
  }
  const cards = [];
  let card = null;
  for (const line of lines) {
    const m = /^(?:[\w-]+\.)?([\w-]+)((?:;(?:"[^"]*"|[^:";])*)*):(.*)$/.exec(line);
    if (!m) continue;
    const name = m[1].toUpperCase();
    const params = m[2].toUpperCase();
    let value = m[3];
    if (name === 'BEGIN' && value.trim().toUpperCase() === 'VCARD') { card = { emails: [], phones: [], tags: [], notes: [] }; continue; }
    if (!card) continue;
    if (params.includes('QUOTED-PRINTABLE')) value = quotedPrintable(value, /CHARSET=([\w-]+)/.exec(params)?.[1]);
    const preferred = params.includes('PREF');
    const add = (list, v) => v && (preferred ? list.unshift(v) : list.push(v));
    if (name === 'END' && value.trim().toUpperCase() === 'VCARD') { cards.push(card); card = null; }
    else if (name === 'FN') card.fn = unescape(value).trim();
    else if (name === 'N') { const [last = '', first = '', middle = ''] = splitOn(value, ';'); card.n = [first, middle, last].filter(Boolean).join(' ').trim(); }
    else if (name === 'EMAIL') add(card.emails, unescape(value).trim());
    else if (name === 'TEL') add(card.phones, unescape(value).replace(/^tel:/i, '').trim());
    else if (name === 'ORG') card.org = splitOn(value, ';').filter(Boolean).join(', ').trim();
    else if (name === 'BDAY') card.birthday = readBirthday(value.trim());
    else if (name === 'ADR') card.address = splitOn(value, ';').map((s) => s.trim()).filter(Boolean).join(', ');
    else if (name === 'NOTE') card.notes.push(unescape(value));
    else if (name === 'CATEGORIES') card.tags.push(...splitOn(value, ',').map((t) => t.trim()).filter(Boolean));
    else if (name === 'X-UNDERSTORY-FAVORITE') card.favorite = value.trim() === '1';
    else if (name === 'X-UNDERSTORY-COLOR') card.color = /^#[0-9a-f]{6}$/i.test(value.trim()) ? value.trim() : '';
  }
  return cards.map((c) => {
    const [email = '', ...moreEmails] = c.emails;
    const [phone = '', ...morePhones] = c.phones;
    const extra = [moreEmails.length && `Other email: ${moreEmails.join(', ')}`, morePhones.length && `Other phone: ${morePhones.join(', ')}`].filter(Boolean);
    return {
      name: c.fn || c.n || c.org || email, email, phone, org: c.org || '', birthday: c.birthday || '', address: c.address || '',
      notes: [...c.notes, ...extra].join('\n'), tags: [...new Set(c.tags)], favorite: !!c.favorite, color: c.color || '', account: '',
    };
  }).filter((c) => !isBlank(c));
}

const fold = (line) => {
  const chars = [...line];
  const parts = [chars.slice(0, 74).join('')];
  for (let i = 74; i < chars.length; i += 73) parts.push(' ' + chars.slice(i, i + 73).join(''));
  return parts.join('\r\n');
};
export function toVCards(list) {
  return list.map((c) => {
    const words = String(c.name || '').trim().split(/\s+/);
    const last = words.length > 1 ? words.pop() : '';
    return [
      'BEGIN:VCARD', 'VERSION:3.0', `FN:${escape(c.name)}`, `N:${escape(last)};${escape(words.join(' '))};;;`,
      c.email && `EMAIL;TYPE=INTERNET:${escape(c.email)}`, c.phone && `TEL;TYPE=CELL:${escape(c.phone)}`, c.org && `ORG:${escape(c.org)}`,
      parseBirthday(c.birthday) && `BDAY:${c.birthday}`, c.address && `ADR;TYPE=HOME:;;${escape(c.address)};;;;`,
      c.notes && `NOTE:${escape(c.notes)}`, c.tags?.length && `CATEGORIES:${c.tags.map(escape).join(',')}`,
      c.favorite && 'X-UNDERSTORY-FAVORITE:1', c.color && `X-UNDERSTORY-COLOR:${c.color}`, 'END:VCARD',
    ].filter(Boolean).map(fold).join('\r\n');
  }).join('\r\n') + '\r\n';
}

// ---------------------------------------------------------------- duplicates

const plain = (s) => String(s || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();
const digitsOf = (s) => String(s || '').replace(/\D/g, '');
/** True when importing `card` would add nothing to the contact we already have. */
export const sameCard = (have, card) => plain(have.name) === plain(card.name)
  && ['email', 'org', 'birthday', 'address', 'notes'].every((k) => !plain(card[k]) || plain(card[k]) === plain(have[k]))
  && (!digitsOf(card.phone) || digitsOf(card.phone) === digitsOf(have.phone))
  && (card.tags || []).every((tag) => (have.tags || []).includes(tag));

/** Groups contacts that share a name, an email address or a phone number. */
export function findDuplicates(list) {
  const parent = new Map(list.map((c) => [c.id, c.id]));
  const root = (id) => { while (parent.get(id) !== id) id = parent.get(id); return id; };
  const seen = new Map();
  const why = new Map();
  for (const c of list) {
    const digits = String(c.phone || '').replace(/\D/g, '');
    const keys = [['name', plain(c.name)], ['email', plain(c.email)], ['phone', digits.length >= 6 ? digits : '']];
    for (const [kind, value] of keys) {
      if (!value) continue;
      const key = kind + ':' + value;
      if (!seen.has(key)) { seen.set(key, c.id); continue; }
      parent.set(root(c.id), root(seen.get(key)));
      why.set(c.id, (why.get(c.id) || new Set()).add(kind));
    }
  }
  const groups = new Map();
  for (const c of list) groups.set(root(c.id), [...(groups.get(root(c.id)) || []), c]);
  return [...groups.values()].filter((g) => g.length > 1).map((g) => ({ items: g, why: [...new Set(g.flatMap((c) => [...(why.get(c.id) || [])]))] }));
}

/** One contact holding everything the group knew. The fullest (then oldest) card is kept. */
export function mergeContacts(items) {
  const filled = (c) => FIELDS.filter((k) => c[k]).length;
  const [keep, ...rest] = [...items].sort((a, b) => filled(b) - filled(a) || a.createdAt - b.createdAt);
  const merged = { ...keep, tags: [...new Set([keep, ...rest].flatMap((c) => c.tags || []))], favorite: [keep, ...rest].some((c) => c.favorite) };
  const extra = [];
  for (const other of rest) {
    for (const k of FIELDS) {
      if (k === 'notes' || !other[k]) continue;
      if (!merged[k]) merged[k] = other[k];
      else if (plain(merged[k]) !== plain(other[k]) && (k === 'email' || k === 'phone' || k === 'address')) extra.push(`Other ${k}: ${other[k]}`);
    }
  }
  merged.notes = [...new Set([...[keep, ...rest].map((c) => String(c.notes || '').trim()), ...extra].filter(Boolean))].join('\n');
  return { keep, remove: rest, merged };
}
