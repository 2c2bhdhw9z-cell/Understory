/** Just enough of the zip format for export and import: deflate via node:zlib, UTF-8 names, no zip64. */
import { deflateRawSync, inflateRawSync } from 'node:zlib';

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});

export function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function dosTime(ms) {
  const d = new Date(Number.isFinite(ms) ? ms : Date.now());
  if (d.getFullYear() < 1980) return [0, 33];
  return [
    (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1),
    ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  ];
}

/** entries: [{ name, data?, modified? }]. A name ending in "/" is a folder. */
export function zip(entries) {
  if (entries.length > 0xffff) throw new Error('Too many files for one zip.');
  const body = [];
  const directory = [];
  let offset = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.name, 'utf8');
    const data = entry.data || Buffer.alloc(0);
    const packed = data.length ? deflateRawSync(data) : data;
    const method = packed.length < data.length ? 8 : 0;
    const stored = method ? packed : data;
    const [time, date] = dosTime(entry.modified);
    // The fields shared by the local header and the central directory record.
    const common = Buffer.alloc(26);
    common.writeUInt16LE(20, 0);
    common.writeUInt16LE(0x0800, 2);
    common.writeUInt16LE(method, 4);
    common.writeUInt16LE(time, 6);
    common.writeUInt16LE(date, 8);
    common.writeUInt32LE(crc32(data), 10);
    common.writeUInt32LE(stored.length, 14);
    common.writeUInt32LE(data.length, 18);
    common.writeUInt16LE(name.length, 22);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    common.copy(local, 4);
    const record = Buffer.alloc(46);
    record.writeUInt32LE(0x02014b50, 0);
    record.writeUInt16LE(0x0314, 4); // made on Unix
    common.copy(record, 6);
    record.writeUInt32LE(entry.name.endsWith('/') ? 0x41ed0010 : 0x81a40000, 38);
    record.writeUInt32LE(offset, 42);
    body.push(local, name, stored);
    directory.push(record, name);
    offset += local.length + name.length + stored.length;
  }
  const size = directory.reduce((n, b) => n + b.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(size, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...body, ...directory, end]);
}

/** Returns [{ name, data }]. Throws a readable Error for anything damaged, encrypted or too large. */
export function unzip(buf, { maxEntries = 20_000, maxTotal = 256 * 1024 * 1024 } = {}) {
  const bad = () => new Error('That is not a readable zip file.');
  let end = -1;
  for (let i = buf.length - 22; i >= 0 && i >= buf.length - 22 - 0xffff; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { end = i; break; }
  }
  if (end < 0) throw bad();
  const count = buf.readUInt16LE(end + 10);
  if (count > maxEntries) throw new Error('That zip holds too many files.');
  const out = [];
  let total = 0;
  try {
    let at = buf.readUInt32LE(end + 16);
    for (let i = 0; i < count; i++) {
      if (buf.readUInt32LE(at) !== 0x02014b50) throw bad();
      const flags = buf.readUInt16LE(at + 8);
      const method = buf.readUInt16LE(at + 10);
      const crc = buf.readUInt32LE(at + 16);
      const packedSize = buf.readUInt32LE(at + 20);
      const size = buf.readUInt32LE(at + 24);
      const nameLength = buf.readUInt16LE(at + 28);
      const local = buf.readUInt32LE(at + 42);
      const name = buf.toString('utf8', at + 46, at + 46 + nameLength);
      at += 46 + nameLength + buf.readUInt16LE(at + 30) + buf.readUInt16LE(at + 32);
      if (flags & 1) throw new Error('Password-protected zips are not supported.');
      if (buf.readUInt32LE(local) !== 0x04034b50) throw bad();
      const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
      total += size;
      if (total > maxTotal) throw new Error('That zip is too large once unpacked.');
      const packed = buf.subarray(start, start + packedSize);
      let data;
      if (method === 0) data = packed;
      else if (method === 8) data = inflateRawSync(packed, { maxOutputLength: size || 1 });
      else throw new Error('That zip uses a compression method that is not supported.');
      if (data.length !== size || crc32(data) !== crc) throw bad();
      out.push({ name, data });
    }
  } catch (e) {
    // Truncated or lying headers surface as RangeError or zlib errors.
    throw e.code || e instanceof RangeError ? bad() : e;
  }
  return out;
}
