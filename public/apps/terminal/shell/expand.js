// Word expansion: ~, $variables, $(commands), word splitting and *?[] globs.
import { join, normalize } from './paths.js';

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** One path segment of a glob as a RegExp, or null when it has no wildcards. */
function segmentRegex(seg) {
  let re = '';
  let magic = false;
  for (let j = 0; j < seg.length; j++) {
    const [c, live] = seg[j];
    if (live && c === '*') { re += '.*'; magic = true; }
    else if (live && c === '?') { re += '.'; magic = true; }
    else if (live && c === '[') {
      const close = seg.findIndex((x, k) => k > j + 1 && x[0] === ']');
      if (close < 0) { re += '\\['; continue; }
      let body = seg.slice(j + 1, close).map((x) => x[0]).join('');
      const negated = body[0] === '!' || body[0] === '^';
      if (negated) body = body.slice(1);
      re += `[${negated ? '^' : ''}${body.replace(/\\/g, '\\\\').replace(/^\^/, '\\^')}]`;
      magic = true;
      j = close;
    } else re += escapeRe(c);
  }
  if (!magic) return null;
  try { return new RegExp(`^${re}$`, 'u'); } catch { return null; }
}

/** chunks: [{ s, live }] where `live` marks unquoted text that may hold wildcards. */
async function glob(chunks, env) {
  const chars = [];
  for (const { s, live } of chunks) for (const c of s) chars.push([c, live]);
  const segments = [[]];
  for (const [c, live] of chars) {
    if (c === '/') segments.push([]);
    else segments[segments.length - 1].push([c, live]);
  }
  const absolute = chars[0]?.[0] === '/';
  let matches = [{ dir: absolute ? '/' : env.cwd, shown: absolute ? '/' : '', folder: true }];
  for (let i = absolute ? 1 : 0; i < segments.length; i++) {
    const seg = segments[i];
    const last = i === segments.length - 1;
    const text = seg.map((x) => x[0]).join('');
    if (!text) { // "a//b" or a trailing slash, which keeps folders only
      if (last) matches = matches.filter((m) => m.folder).map((m) => ({ ...m, shown: m.shown.replace(/\/?$/, '/') }));
      continue;
    }
    const regex = segmentRegex(seg);
    const next = [];
    for (const m of matches) {
      const add = (name, folder) => next.push({ dir: join(m.dir, name), shown: m.shown + name + (last ? '' : '/'), folder });
      if (!regex && (text === '.' || text === '..')) {
        next.push({ dir: normalize(`${m.dir}/${text}`), shown: m.shown + text + (last ? '' : '/'), folder: true });
        continue;
      }
      for (const entry of await env.list(m.dir)) {
        const folder = entry.type === 'dir';
        if (!last && !folder) continue;
        if (!regex) { if (entry.name === text) add(entry.name, folder); }
        else if ((entry.name[0] !== '.' || text[0] === '.') && regex.test(entry.name)) add(entry.name, folder);
      }
    }
    matches = next;
  }
  return matches.map((m) => m.shown).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
}

/**
 * Expands one parsed word into zero or more strings.
 * env: { get(name), sub(source) -> output, list(dir) -> entries, cwd }
 */
export async function expandWord(word, env, { split = true, globbing = true } = {}) {
  let parts = word.parts;
  const first = parts[0];
  if (first?.k === 'lit' && !first.q && (first.v.startsWith('~/') || (first.v === '~' && parts.length === 1))) {
    parts = [{ k: 'lit', v: first.v === '~' ? '/' : first.v.slice(1), q: false }, ...parts.slice(1)]; // home is /
  }
  const fields = [];
  let current = null;
  const add = (s, live) => (current ||= []).push({ s, live });
  const end = () => {
    if (current) fields.push(current);
    current = null;
  };
  for (const part of parts) {
    if (part.k === 'lit') { add(part.v, !part.q); continue; }
    const value = part.k === 'var' ? String(env.get(part.name) ?? '') : await env.sub(part.src);
    if (part.q || !split) { add(value, false); continue; }
    if (!value) continue;
    if (/^\s/.test(value)) end();
    value.split(/\s+/).filter(Boolean).forEach((piece, i) => {
      if (i) end();
      add(piece, true);
    });
    if (/\s$/.test(value)) end();
  }
  end();

  const out = [];
  for (const field of fields) {
    const text = field.map((c) => c.s).join('');
    if (globbing && field.some((c) => c.live && /[*?[]/.test(c.s))) {
      const found = await glob(field, env);
      if (found.length) {
        out.push(...found);
        continue;
      }
    }
    out.push(text);
  }
  return out;
}
