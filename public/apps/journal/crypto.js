// Encryption that happens here in the browser. Entries are sealed with a random AES-256-GCM key; that key is
// itself sealed with a key made from the passphrase (PBKDF2-SHA-256). Changing the passphrase re-seals one small record.
const te = new TextEncoder();
const td = new TextDecoder();

export const available = !!globalThis.crypto?.subtle;
export const ITERATIONS = 600_000;

const b64 = (buf) => {
  const a = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < a.length; i += 0x8000) s += String.fromCharCode(...a.subarray(i, i + 0x8000));
  return btoa(s);
};
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

const newSalt = () => b64(crypto.getRandomValues(new Uint8Array(16)));

async function deriveKey(passphrase, salt, iterations) {
  const base = await crypto.subtle.importKey('raw', te.encode(passphrase.normalize('NFC')), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt: unb64(salt), iterations },
    base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'],
  );
}

/** A fresh random IV for every save. */
export async function seal(key, value) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, te.encode(JSON.stringify(value)));
  return { v: 1, iv: b64(iv), data: b64(data) };
}

export async function unseal(key, box) {
  const buf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(box.iv) }, key, unb64(box.data));
  return JSON.parse(td.decode(buf));
}

const dataKey = (raw) => crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
async function record(passphrase, raw) {
  const salt = newSalt();
  const kek = await deriveKey(passphrase, salt, ITERATIONS);
  return { salt, iter: ITERATIONS, wrapped: await seal(kek, b64(raw)), off: false };
}
/** Throws when the passphrase is wrong: GCM rejects it. */
async function rawKey(passphrase, lock) {
  const kek = await deriveKey(passphrase, lock.salt, lock.iter);
  return unb64(await unseal(kek, lock.wrapped));
}

/** A new lock: the key to use now, and the record to store. */
export async function createLock(passphrase) {
  const raw = crypto.getRandomValues(new Uint8Array(32));
  return { key: await dataKey(raw), record: await record(passphrase, raw) };
}
export const openLock = async (passphrase, lock) => dataKey(await rawKey(passphrase, lock));
export const changeLock = async (current, next, lock) => record(next, await rawKey(current, lock));
