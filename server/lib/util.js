import crypto from 'node:crypto';
import path from 'node:path';

export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

export const id = (n = 9) => crypto.randomBytes(n).toString('base64url');

export async function readBody(req, limit = 64 * 1024 * 1024) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    // Keep reading (and discarding) past the limit: stopping early drops the connection before the refusal arrives.
    if (size <= limit) chunks.push(c);
    else chunks.length = 0;
  }
  if (size > limit) throw new HttpError(413, `That is too large (${Math.round(limit / 1048576)} MB limit).`);
  return Buffer.concat(chunks);
}

/** Nothing real nests this far, and JSON.stringify recurses: a value like that could be stored once and never saved again. */
export function tooDeep(value, max = 100) {
  const stack = [[value, 1]];
  while (stack.length) {
    const [v, depth] = stack.pop();
    if (depth > max) return true;
    for (const x of Object.values(v || {})) if (x && typeof x === 'object') stack.push([x, depth + 1]);
  }
  return false;
}

export function parseCookies(header = '') {
  const out = {};
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return out;
}

export const MIME = {
  html: 'text/html; charset=utf-8', htm: 'text/html; charset=utf-8', css: 'text/css; charset=utf-8',
  js: 'text/javascript; charset=utf-8', mjs: 'text/javascript; charset=utf-8', json: 'application/json; charset=utf-8',
  txt: 'text/plain; charset=utf-8', md: 'text/markdown; charset=utf-8', csv: 'text/csv; charset=utf-8',
  xml: 'text/xml; charset=utf-8', py: 'text/x-python; charset=utf-8', sh: 'text/x-sh; charset=utf-8',
  svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
  ico: 'image/x-icon', bmp: 'image/bmp', wav: 'audio/wav', mp3: 'audio/mpeg', ogg: 'audio/ogg', m4a: 'audio/mp4',
  flac: 'audio/flac', mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', pdf: 'application/pdf',
  zip: 'application/zip', woff2: 'font/woff2', ics: 'text/calendar; charset=utf-8', vcf: 'text/vcard; charset=utf-8',
};

export const mimeFor = (name) => MIME[path.extname(name).slice(1).toLowerCase()] || 'application/octet-stream';
export const isTextMime = (mime) => /^text\/|json|javascript|xml/.test(mime);
