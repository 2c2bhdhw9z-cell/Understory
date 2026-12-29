// Turns project files into something a sandbox can run: relative imports, stylesheets, scripts and images
// are inlined, because a sandboxed page cannot read the user's files itself.
import { parentOf, nameOf, extOf, ROOT } from './tree.js';
import { pageBridge } from './sandbox.js';
import * as C from '/vendor/codemirror.js';

export const isLocal = (ref) => !!ref && !/^([a-z][a-z0-9+.-]*:|\/\/|#|\?)/i.test(ref.trim());

/** The folder a file's code may read from: its project, or its own folder outside the Projects. */
export function projectOf(path) {
  const parts = path.split('/');
  return path.startsWith(ROOT + '/') && parts.length > 3 ? parts.slice(0, 3).join('/') : parentOf(path);
}
/* Previewed and run code can talk to the network, so it must never be handed the person's other files. */
export const inProject = (target, from) => target.startsWith(`${projectOf(from)}/`);

/** Path in the user's files that `ref`, written inside the file `from`, points to. "/x" means the project root. */
export function resolveRef(ref, from) {
  const clean = ref.trim().split(/[?#]/)[0];
  const base = clean.startsWith('/') ? projectOf(from) : parentOf(from);
  const parts = base.split('/').filter(Boolean);
  for (const seg of clean.split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') parts.pop();
    else { try { parts.push(decodeURIComponent(seg)); } catch { parts.push(seg); } }
  }
  return '/' + parts.join('/');
}

const base64 = (bytes) => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};

/** The relative specifiers of import / export-from / import() in the code, read from its syntax tree
    (so that a path mentioned in a comment or a string is left alone). */
export function readImports(code) {
  const specs = [];
  let module = false;
  C.javascriptLanguage.parser.parse(code).iterate({
    enter(ref) {
      const { node } = ref;
      if (node.name === 'ImportDeclaration' || node.name === 'ExportDeclaration') module = true;
      if (node.name !== 'String') return;
      const up = node.parent;
      const dynamic = up?.name === 'ArgList' && up.parent?.firstChild?.name === 'import' || up?.name === 'DynamicImport';
      if (!dynamic && up?.name !== 'ImportDeclaration' && up?.name !== 'ExportDeclaration') return;
      const value = code.slice(node.from + 1, node.to - 1);
      if (/^\.{0,2}\//.test(value)) specs.push({ from: node.from, to: node.to, value });
    },
  });
  return { specs, module };
}

/* A previewed page shares the desktop's thread, so an endless loop in it would freeze everything, editor and all.
   Every loop body first calls a guard (defined by the page bridge) that throws after 1.5 s without a pause. */
export function guardLoops(code) {
  const inserts = [];
  C.javascriptLanguage.parser.parse(code).iterate({
    enter(ref) {
      if (!/^(For|While|Do)Statement$/.test(ref.name)) return;
      const { node } = ref;
      const body = ref.name === 'DoStatement' ? node.firstChild?.nextSibling : node.lastChild;
      if (!body) return;
      if (body.name === 'Block') inserts.push([body.from + 1, '__loopGuard();']);
      else inserts.push([body.from, '{__loopGuard();'], [body.to, '}']);
    },
  });
  let out = code;
  for (const [at, text] of inserts.sort((a, b) => b[0] - a[0])) out = out.slice(0, at) + text + out.slice(at);
  return out;
}

/** The module as a data: URL with its relative imports rewritten to data: URLs too. */
async function moduleUrl(path, code, read, files, stack, cache, change = (x) => x) {
  let out = code;
  for (const m of readImports(code).specs.reverse()) {
    const target = resolveRef(m.value, path);
    if (!inProject(target, path)) throw new Error(`“${m.value}” is outside this project, so it is not loaded.`);
    if (target === path || stack.includes(target)) throw new Error(`Circular import: ${nameOf(path)} and ${nameOf(target)} import each other.`);
    let url = cache.get(target);
    if (!url) {
      let source;
      try { source = await read(target); } catch { throw new Error(`Cannot find “${m.value}”, imported by ${nameOf(path)}.`); }
      if (extOf(target) === '.json') source = `export default ${source}`;
      files.push(nameOf(target));
      url = await moduleUrl(target, source, read, files, [...stack, path], cache, change);
      cache.set(target, url);
    }
    out = `${out.slice(0, m.from)}'${url}'${out.slice(m.to)}`;
  }
  return `data:text/javascript;base64,${base64(new TextEncoder().encode(`${change(out)}\n//# sourceURL=${nameOf(path)}`))}`;
}

export async function buildJob(path, read) {
  const code = await read(path);
  const files = [nameOf(path)];
  const url = await moduleUrl(path, code, read, files, [], new Map());
  return { code, url, name: nameOf(path), module: readImports(code).module, files };
}

const MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.mp4': 'video/mp4', '.webm': 'video/webm', '.woff2': 'font/woff2' };
const safe = (code, tag) => code.replace(new RegExp(`</(${tag})`, 'gi'), '<\\/$1');

/** One self-contained HTML document from a page and the local files it names. */
export async function buildPage(path, source, read, readBytes) {
  const doc = new DOMParser().parseFromString(source, 'text/html');
  const deps = new Set();
  const missing = [];
  const load = async (ref, from, fn) => {
    const target = resolveRef(ref, from);
    if (!inProject(target, path)) { missing.push(`${ref} (outside this project)`); return null; }
    deps.add(target);
    try { return await fn(target); } catch { missing.push(ref); return null; }
  };
  const dataUrl = async (ref, from) => {
    const bytes = await load(ref, from, readBytes);
    return bytes && `data:${MIME[extOf(resolveRef(ref, from))] || 'application/octet-stream'};base64,${base64(bytes)}`;
  };
  const inlineCss = async (css, from) => {
    let out = css;
    for (const m of [...css.matchAll(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g)].reverse()) {
      if (!isLocal(m[2])) continue;
      const url = await dataUrl(m[2], from);
      if (url) out = out.slice(0, m.index) + `url("${url}")` + out.slice(m.index + m[0].length);
    }
    return out;
  };

  for (const link of doc.querySelectorAll('link[rel~="stylesheet"][href]')) {
    const href = link.getAttribute('href');
    if (!isLocal(href)) continue;
    const css = await load(href, path, read);
    if (css == null) continue;
    const style = doc.createElement('style');
    if (link.media) style.media = link.media;
    style.textContent = safe(await inlineCss(css, resolveRef(href, path)), 'style');
    link.replaceWith(style);
  }
  for (const style of doc.querySelectorAll('style')) style.textContent = safe(await inlineCss(style.textContent, path), 'style');
  const later = [];
  for (const script of doc.querySelectorAll('script')) {
    const src = script.getAttribute('src');
    const module = script.type === 'module';
    if (src !== null && !isLocal(src)) continue;
    const from = src === null ? path : resolveRef(src, path);
    let code = src === null ? script.textContent : await load(src, path, read);
    if (code == null) { script.remove(); continue; }
    if (module) {
      const url = await moduleUrl(from, code, read, [], [], new Map(), guardLoops);
      for (const m of readImports(code).specs) deps.add(resolveRef(m.value, from));
      script.removeAttribute('src');
      script.textContent = `import ${JSON.stringify(url)};`;
    } else if (/^$|javascript/i.test(script.type) && src === null) {
      script.textContent = safe(guardLoops(code), 'script');
    } else if (src !== null) {
      script.removeAttribute('src');
      script.textContent = `${safe(guardLoops(code), 'script')}\n//# sourceURL=${nameOf(from)}`;
      // An inline script cannot be deferred, so a deferred one moves to the end of the page.
      if (script.hasAttribute('defer')) later.push(script);
    }
  }
  for (const script of later) doc.body.append(script);
  for (const el of doc.querySelectorAll('img[src], audio[src], video[src], source[src], link[rel~="icon"][href]')) {
    const attr = el.tagName === 'LINK' ? 'href' : 'src';
    const ref = el.getAttribute(attr);
    if (!isLocal(ref)) continue;
    const url = await dataUrl(ref, path);
    if (url) el.setAttribute(attr, url);
  }
  const bridge = doc.createElement('script');
  bridge.textContent = `(${pageBridge})();`;
  doc.head.prepend(bridge);
  return { doc: `<!doctype html>\n${doc.documentElement.outerHTML}`, deps, missing };
}
