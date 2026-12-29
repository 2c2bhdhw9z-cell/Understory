// Paths in the user's virtual file system. "/" is the home folder, shown as "~" in the prompt.

export function normalize(p) {
  const out = [];
  for (const part of String(p).split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') out.pop();
    else out.push(part);
  }
  return '/' + out.join('/');
}

/** A path as typed (relative, absolute or ~) against the current folder. */
export function resolve(cwd, p) {
  const s = String(p);
  if (s === '~' || s.startsWith('~/')) return normalize(s.slice(1));
  return normalize(s.startsWith('/') ? s : `${cwd}/${s}`);
}

export const dirname = (p) => normalize(p.split('/').filter(Boolean).slice(0, -1).join('/'));
export const basename = (p) => p.split('/').filter(Boolean).pop() || '';
export const join = (dir, name) => (dir === '/' ? `/${name}` : `${dir}/${name}`);
export const isInside = (p, dir) => p === dir || p.startsWith(dir === '/' ? '/' : `${dir}/`);
export const tilde = (p) => (p === '/' ? '~' : `~${p}`);
