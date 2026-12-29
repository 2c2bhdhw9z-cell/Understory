// One renderer for every place a slide appears: editor, thumbnails, full screen, export and print.
// A slide is drawn at 1280×720 and scaled by its container.
import { escapeHtml } from '@os/ui';
import { themeOf } from './model.js';

export const W = 1280;
export const H = 720;

export const SLIDE_CSS = `
.sl{position:relative;width:1280px;height:720px;overflow:hidden;box-sizing:border-box;text-align:left;line-height:1.3;letter-spacing:normal;
  color:var(--s-fg);background:radial-gradient(130% 100% at 12% 0%,var(--s-bg2),var(--s-bg) 72%);font-family:Figtree,system-ui,sans-serif;font-weight:400}
.sl *{box-sizing:border-box;margin:0;padding:0;min-width:0}
.sl h1,.sl h2,.sl h3,.sl blockquote,.sl .sl-big{font-family:Fraunces,Georgia,serif;font-weight:600;line-height:1.12;overflow-wrap:break-word;white-space:pre-wrap;color:inherit}
.sl .sl-deco{position:absolute;pointer-events:none}
.sl .sl-hills{left:0;bottom:0;width:1280px;height:190px}
.sl .sl-leaf{right:-30px;top:-24px;width:230px;height:230px;opacity:.16}
.sl .sl-box{position:absolute;display:flex;flex-direction:column;overflow:hidden}
.sl-title .sl-box{left:110px;right:110px;top:90px;bottom:150px;justify-content:center;gap:30px}
.sl-title h1{font-size:calc(100px * var(--fit,1))}
.sl .sl-sub{font-size:calc(36px * var(--size,1));color:var(--s-muted);white-space:pre-wrap;overflow-wrap:break-word}
.sl .sl-head{position:absolute;left:92px;right:92px;top:62px;font-size:calc(58px * var(--tfit,1))}
.sl .sl-rule{position:absolute;left:94px;top:150px;width:90px;height:7px;border-radius:4px;background:var(--s-accent)}
.sl-bullets .sl-box{left:92px;right:92px;top:196px;bottom:50px}
.sl .sl-list{list-style:none;font-size:calc(38px * var(--fit,1));display:flex;flex-direction:column;gap:.55em}
.sl .sl-list li{position:relative;padding-left:1.35em;white-space:pre-wrap;overflow-wrap:break-word;flex:none}
.sl .sl-list li::before{content:'';position:absolute;left:.12em;top:.36em;width:.55em;height:.55em;background:var(--s-accent);border-radius:0 100% 0 100%}
.sl .sl-list li.lvl2{margin-left:1.5em;font-size:.82em;color:var(--s-muted)}
.sl .sl-list li.lvl2::before{width:.4em;height:.4em;top:.46em;border-radius:50%}
.sl .sl-list li.sl-wait{visibility:hidden}
.sl-columns .sl-box{top:192px;bottom:50px;width:520px;gap:22px}
.sl-columns .sl-box.a{left:92px}.sl-columns .sl-box.b{right:92px}
.sl-columns h3{font-size:36px;color:var(--s-accent);flex:none}
.sl-columns .sl-list{font-size:calc(32px * var(--fit,1))}
.sl-image .sl-pic{position:absolute;left:92px;right:92px;top:176px;bottom:96px;border-radius:18px;overflow:hidden;display:flex;align-items:center;justify-content:center;background:rgba(127,127,127,.14)}
.sl-image .sl-pic img{width:100%;height:100%;object-fit:cover;display:block}
.sl-image .sl-pic img.contain{object-fit:contain}
.sl-image .sl-cap{position:absolute;left:92px;right:92px;bottom:34px;font-size:28px;color:var(--s-muted);text-align:center;white-space:pre-wrap}
.sl-quote .sl-mark{position:absolute;left:74px;top:20px;font:600 260px/1 Fraunces,Georgia,serif;color:var(--s-accent);opacity:.55}
.sl-quote .sl-box{left:170px;right:130px;top:130px;bottom:110px;justify-content:center;gap:38px}
.sl-quote blockquote{font-size:calc(60px * var(--fit,1));font-weight:400}
.sl-quote .sl-author{font-size:30px;color:var(--s-accent);white-space:pre-wrap}
.sl-quote .sl-author:not(.is-empty)::before{content:'— '}
.sl-number .sl-box{left:90px;right:90px;top:70px;bottom:120px;justify-content:center;align-items:center;text-align:center;gap:14px}
.sl-number .sl-big{font-size:calc(250px * var(--fit,1));color:var(--s-accent);line-height:1;align-self:stretch}
.sl-number h2{font-size:54px;align-self:stretch}
.sl-number .sl-sub{font-size:30px;align-self:stretch}
.sl-section .sl-band{position:absolute;left:0;top:0;bottom:0;width:30px;background:var(--s-accent)}
.sl-section .sl-box{left:130px;right:110px;top:90px;bottom:140px;justify-content:flex-end;gap:20px}
.sl-section .sl-kicker{font-size:30px;font-weight:600;letter-spacing:.14em;text-transform:uppercase;color:var(--s-accent)}
.sl-section h1{font-size:calc(92px * var(--fit,1))}
.sl .sl-page{position:absolute;right:30px;bottom:20px;font-size:22px;color:var(--s-muted);font-variant-numeric:tabular-nums}
.sl.sl-center .sl-head{text-align:center}
.sl.sl-center .sl-rule{left:595px}
.sl.sl-center .sl-box{align-items:center;text-align:center}
.sl.sl-center .sl-box>h1,.sl.sl-center .sl-box>h3,.sl.sl-center .sl-box>blockquote,.sl.sl-center .sl-box>div{align-self:stretch}
.sl.sl-center .sl-list{width:fit-content;max-width:100%;text-align:left}
`;

export const themeStyle = (id) => {
  const t = themeOf(id);
  return `--s-bg:${t.bg};--s-bg2:${t.bg2};--s-fg:${t.fg};--s-muted:${t.muted};--s-accent:${t.accent}`;
};

/** Long text shrinks so that it stays on the slide. Returns CSS variables. */
export function fitStyle(slide) {
  const weight = (text, per) => String(text).split('\n').filter((l) => l.trim()).reduce((n, l) => n + Math.max(1, Math.ceil(l.length / per)), 0);
  const step = (w) => (w <= 6 ? 1 : w <= 7 ? 0.9 : w <= 9 ? 0.76 : w <= 12 ? 0.6 : w <= 16 ? 0.48 : 0.38);
  const long = (text, a, b) => (text.length > b ? 0.55 : text.length > a ? 0.74 : 1);
  let fit = 1;
  if (slide.layout === 'bullets') fit = step(weight(slide.body, 52));
  if (slide.layout === 'columns') fit = step(Math.max(weight(slide.body, 27), weight(slide.body2, 27)));
  if (slide.layout === 'title' || slide.layout === 'section') fit = long(slide.title, 34, 70);
  if (slide.layout === 'quote') fit = long(slide.quote, 130, 260);
  if (slide.layout === 'number') fit = slide.number.length > 10 ? 0.4 : slide.number.length > 6 ? 0.62 : 1;
  const size = 1 + 0.13 * (slide.size || 0);
  return `--fit:${fit * size};--tfit:${long(slide.title, 36, 64) * size};--size:${size}`;
}

// contenteditable="plaintext-only" keeps pasted markup out where the browser supports it.
const PLAIN = (() => {
  const d = document.createElement('div');
  try { d.contentEditable = 'plaintext-only'; } catch { return 'true'; }
  return d.contentEditable === 'plaintext-only' ? 'plaintext-only' : 'true';
})();

const hills = `<svg class="sl-deco sl-hills" viewBox="0 0 1280 190" preserveAspectRatio="none" aria-hidden="true" style="fill:var(--s-accent)">
<path opacity=".10" d="M0 120C180 60 330 70 520 120s380 40 520-20 180-30 240-20v110H0Z"/><path opacity=".17" d="M0 160c160-30 300-50 470-10s300 30 450-5 260-20 360 0v45H0Z"/></svg>`;
const leaf = `<svg class="sl-deco sl-leaf" viewBox="0 0 100 100" aria-hidden="true" style="fill:var(--s-accent)"><path d="M92 8C50 6 14 28 14 62c0 10 4 18 8 22C30 58 48 38 72 26 50 44 36 62 28 90c4 2 9 3 14 3 36 0 52-42 50-85Z"/></svg>`;

/**
 * HTML of one slide (the element with class "sl" included).
 * opts: theme, editable, image(path) → url, shown = number of bullets revealed so far.
 */
export function slideHTML(slide, { theme = 'moss', editable = false, image, shown = null, number = null } = {}) {
  const text = (tag, field, label, cls = '', multi = false) => {
    const value = slide[field] || '';
    if (!editable) return value.trim() ? `<${tag} class="${cls}">${escapeHtml(value)}</${tag}>` : '';
    return `<${tag} class="${cls}${value ? '' : ' is-empty'}" contenteditable="${PLAIN}" role="textbox" aria-label="${label}" data-field="${field}" data-ph="${label}"${multi ? ' data-multi="1"' : ''}>${escapeHtml(value)}</${tag}>`;
  };
  let revealed = 0;
  const list = (field, label) => {
    const lines = String(slide[field] || '').split('\n');
    if (!editable && !lines.some((l) => l.trim())) return '';
    const items = lines.filter((l) => editable || l.trim()).map((l, i) => {
      const sub = l.startsWith('\t');
      const wait = shown !== null && ++revealed > shown;
      return `<li class="${sub ? 'lvl2' : ''}${wait ? ' sl-wait' : ''}"${editable && i === 0 ? ` data-ph="${label}"` : ''}>${escapeHtml(l.replace(/^\t/, '')) || (editable ? '<br>' : '')}</li>`;
    }).join('');
    const empty = !String(slide[field] || '').trim();
    return editable
      ? `<ul class="sl-list${empty ? ' is-empty' : ''}" contenteditable="true" role="textbox" aria-multiline="true" aria-label="${label}" data-field="${field}" data-list="1">${items}</ul>`
      : `<ul class="sl-list">${items}</ul>`;
  };
  const picture = () => {
    const url = slide.image && image ? image(slide.image) : '';
    const img = url ? `<img class="${slide.fit === 'contain' ? 'contain' : ''}" src="${escapeHtml(url)}" alt="${escapeHtml(slide.caption || slide.title || '')}">` : '';
    if (!editable) return img ? `<div class="sl-pic">${img}</div>` : '';
    return `<div class="sl-pic">${img || '<button type="button" class="sl-pick" data-action="pick">Choose a picture from Files</button>'}</div>`;
  };
  const head = (label = 'Slide title') => `${text('h2', 'title', label, 'sl-head')}<div class="sl-rule"></div>`;
  const body = {
    title: () => `${hills}<div class="sl-box">${text('h1', 'title', 'Title')}${text('div', 'subtitle', 'Subtitle', 'sl-sub', true)}</div>`,
    bullets: () => `${leaf}${head()}<div class="sl-box">${list('body', 'Bullet points')}</div>`,
    columns: () => `${leaf}${head()}<div class="sl-box a">${text('h3', 'head1', 'Left heading')}${list('body', 'Left points')}</div><div class="sl-box b">${text('h3', 'head2', 'Right heading')}${list('body2', 'Right points')}</div>`,
    image: () => `${head()}${picture()}${text('div', 'caption', 'Caption', 'sl-cap', true)}`,
    quote: () => `${leaf}<div class="sl-mark" aria-hidden="true">“</div><div class="sl-box">${text('blockquote', 'quote', 'Quotation', '', true)}${text('div', 'author', 'Who said it', 'sl-author')}</div>`,
    number: () => `${hills}<div class="sl-box">${text('div', 'number', 'Number', 'sl-big')}${text('h2', 'title', 'What it counts')}${text('div', 'subtitle', 'A detail', 'sl-sub', true)}</div>`,
    section: () => `${hills}<div class="sl-band"></div><div class="sl-box">${text('div', 'kicker', 'Part', 'sl-kicker')}${text('h1', 'title', 'Section name')}${text('div', 'subtitle', 'Subtitle', 'sl-sub', true)}</div>`,
  }[slide.layout];
  const page = number ? `<div class="sl-page">${number}</div>` : '';
  return `<div class="sl sl-${slide.layout}${slide.center ? ' sl-center' : ''}" style="${themeStyle(theme)};${fitStyle(slide)}">${body()}${page}</div>`;
}

/** Text of an edited list, one line per bullet; a leading tab marks a sub-bullet. */
export function readList(ul) {
  const clean = (s) => s.replace(/\u00a0/g, ' ').replace(/\n+$/, '').replace(/\n/g, ' ');
  const items = [...ul.childNodes].filter((n) => n.nodeType === 1 || n.textContent.trim());
  return items.map((n) => (n.classList?.contains('lvl2') ? '\t' : '') + clean(n.innerText ?? n.textContent)).join('\n');
}

export const readText = (el) => el.innerText.replace(/\u00a0/g, ' ').replace(/\n$/, '');

export const imageUrls = (ctx) => (path) => ctx.fs.url(path);

export function ensureSlideCss() {
  if (document.getElementById('css-slides-slide')) return;
  document.head.append(Object.assign(document.createElement('style'), { id: 'css-slides-slide', textContent: SLIDE_CSS }));
}
