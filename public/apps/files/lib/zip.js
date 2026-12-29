/**
 * A small ZIP writer and reader (PKWARE APPNOTE): "store" and "deflate" entries, UTF-8 names.
 * Compression uses the browser's CompressionStream / DecompressionStream('deflate-raw').
 */
const TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = TABLE[(c ^ bytes[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function concat(parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

/** Pipes bytes through a (de)compression stream, refusing to grow past `limit`. */
async function transform(bytes, stream, limit = Infinity) {
  const reader = new Blob([bytes]).stream().pipeThrough(stream).getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) {
      reader.cancel().catch(() => {});
      throw new Error('The archive is larger than it claims to be.');
    }
    chunks.push(value);
  }
  return concat(chunks);
}

function dosDateTime(ms) {
  const d = new Date(ms);
  const year = Math.min(2107, Math.max(1980, d.getFullYear()));
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1),
    date: ((year - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}

/** entries: [{ name: 'a/b.txt', data: Uint8Array, modified }] or [{ name: 'a/', dir: true }]. */
export async function createZip(entries, onProgress) {
  if (entries.length > 0xfffe) throw new Error('Too many files for one archive.');
  const encoder = new TextEncoder();
  const locals = [];
  const central = [];
  let offset = 0;
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    const name = encoder.encode(entry.dir && !entry.name.endsWith('/') ? `${entry.name}/` : entry.name);
    const raw = entry.dir ? new Uint8Array(0) : entry.data;
    let method = 0;
    let body = raw;
    if (raw.length > 32) {
      const packed = await transform(raw, new CompressionStream('deflate-raw'));
      if (packed.length < raw.length) { method = 8; body = packed; }
    }
    const crc = crc32(raw);
    const { time, date } = dosDateTime(entry.modified || Date.now());

    const local = new Uint8Array(30 + name.length);
    const l = new DataView(local.buffer);
    l.setUint32(0, 0x04034b50, true);
    l.setUint16(4, 20, true);
    l.setUint16(6, 0x0800, true); // UTF-8 names
    l.setUint16(8, method, true);
    l.setUint16(10, time, true);
    l.setUint16(12, date, true);
    l.setUint32(14, crc, true);
    l.setUint32(18, body.length, true);
    l.setUint32(22, raw.length, true);
    l.setUint16(26, name.length, true);
    local.set(name, 30);

    const record = new Uint8Array(46 + name.length);
    const c = new DataView(record.buffer);
    c.setUint32(0, 0x02014b50, true);
    c.setUint16(4, 0x0314, true); // made on Unix, version 2.0
    c.setUint16(6, 20, true);
    c.setUint16(8, 0x0800, true);
    c.setUint16(10, method, true);
    c.setUint16(12, time, true);
    c.setUint16(14, date, true);
    c.setUint32(16, crc, true);
    c.setUint32(20, body.length, true);
    c.setUint32(24, raw.length, true);
    c.setUint16(28, name.length, true);
    c.setUint32(38, entry.dir ? ((0o40755 << 16) | 0x10) >>> 0 : (0o100644 << 16) >>> 0, true);
    c.setUint32(42, offset, true);
    record.set(name, 46);

    locals.push(local, body);
    central.push(record);
    offset += local.length + body.length;
    onProgress?.(i + 1, entries.length);
  }
  const directory = concat(central);
  const end = new Uint8Array(22);
  const e = new DataView(end.buffer);
  e.setUint32(0, 0x06054b50, true);
  e.setUint16(8, entries.length, true);
  e.setUint16(10, entries.length, true);
  e.setUint32(12, directory.length, true);
  e.setUint32(16, offset, true);
  return concat([...locals, directory, end]);
}

function decodeName(bytes, flags) {
  if (flags & 0x800) return new TextDecoder().decode(bytes);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return new TextDecoder('windows-1252').decode(bytes); }
}

/** Reads the central directory. Each entry has name, dir, size, modified and an async read(). */
export function readZip(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 0xffff); i--) {
    if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('This is not a ZIP archive.');
  const count = view.getUint16(eocd + 10, true);
  let at = view.getUint32(eocd + 16, true);
  if (count === 0xffff || at === 0xffffffff) throw new Error('ZIP64 archives are not supported.');

  const entries = [];
  for (let i = 0; i < count; i++) {
    if (at + 46 > bytes.length || view.getUint32(at, true) !== 0x02014b50) throw new Error('The archive is damaged.');
    const flags = view.getUint16(at + 8, true);
    const method = view.getUint16(at + 10, true);
    const time = view.getUint16(at + 12, true);
    const date = view.getUint16(at + 14, true);
    const crc = view.getUint32(at + 16, true);
    const csize = view.getUint32(at + 20, true);
    const size = view.getUint32(at + 24, true);
    const nameLength = view.getUint16(at + 28, true);
    const extraLength = view.getUint16(at + 30, true);
    const commentLength = view.getUint16(at + 32, true);
    const local = view.getUint32(at + 42, true);
    const name = decodeName(bytes.subarray(at + 46, at + 46 + nameLength), flags);
    const modified = new Date(1980 + (date >> 9), ((date >> 5) & 15) - 1, date & 31, time >> 11, (time >> 5) & 63, (time & 31) * 2).getTime();
    entries.push({
      name,
      dir: name.endsWith('/'),
      size,
      modified,
      async read() {
        if (flags & 1) throw new Error(`“${name}” is password protected.`);
        if (local + 30 > bytes.length || view.getUint32(local, true) !== 0x04034b50) throw new Error('The archive is damaged.');
        const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
        const body = bytes.subarray(start, start + csize);
        let out;
        if (method === 0) out = body.slice();
        else if (method === 8) out = await transform(body, new DecompressionStream('deflate-raw'), size);
        else throw new Error(`“${name}” uses a compression method Files cannot open.`);
        if (out.length !== size || crc32(out) !== crc) throw new Error(`“${name}” is damaged (checksum mismatch).`);
        return out;
      },
    });
    at += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}
