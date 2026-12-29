// A deck as one self-contained web page (pictures and fonts inside it), and printing.
import { escapeHtml } from '@os/ui';
import { slideHTML, SLIDE_CSS } from './view.js';

const dataUrl = (blob) => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(r.result);
  r.onerror = () => reject(r.error);
  r.readAsDataURL(blob);
});

async function fontCss() {
  const faces = [['Figtree', 400, 'figtree-latin-400-normal'], ['Figtree', 600, 'figtree-latin-600-normal'], ['Fraunces', 400, 'fraunces-latin-400-normal'], ['Fraunces', 600, 'fraunces-latin-600-normal']];
  const parts = await Promise.all(faces.map(async ([family, weight, file]) => {
    try {
      const res = await fetch(`/vendor/fonts/${file}.woff2`);
      if (!res.ok) return '';
      return `@font-face{font-family:'${family}';font-weight:${weight};src:url(${await dataUrl(await res.blob())}) format('woff2')}`;
    } catch { return ''; }
  }));
  return parts.join('');
}

async function pictures(deck, ctx) {
  const urls = new Map();
  for (const path of new Set(deck.slides.filter((s) => s.layout === 'image' && s.image).map((s) => s.image))) {
    try {
      const info = await ctx.fs.stat(path);
      const blob = await ctx.fs.readBlob(path);
      urls.set(path, await dataUrl(new Blob([blob], { type: info.mime || blob.type })));
    } catch { urls.set(path, ''); }
  }
  return (path) => urls.get(path) || '';
}

const PAGE_CSS = `
html,body{margin:0;height:100%;background:#000;overflow:hidden;font-family:Figtree,system-ui,sans-serif}
.page{position:fixed;inset:0;display:none}.page.on{display:block}
.page>.sl{position:absolute;left:50%;top:50%;transform-origin:0 0}
.note{display:none;position:fixed;left:0;right:0;bottom:0;max-height:30vh;overflow:auto;background:rgba(10,14,12,.94);color:#eef4e6;padding:14px 22px;font-size:17px;white-space:pre-wrap;z-index:5}
body.notes .page.on .note{display:block}
#hud{position:fixed;right:10px;top:8px;color:#fff;background:rgba(0,0,0,.45);border-radius:8px;padding:3px 9px;font-size:13px;z-index:6}
.sl-list li.sl-wait{visibility:hidden}
.page.on.fade{animation:fade .45s}.page.on.slide{animation:slide .45s}.page.on.rise{animation:rise .45s}.page.on.zoom{animation:zoom .45s}
@keyframes fade{from{opacity:0}}@keyframes slide{from{transform:translateX(100%)}}@keyframes rise{from{transform:translateY(60px);opacity:0}}@keyframes zoom{from{transform:scale(.86);opacity:0}}
`;

const PLAYER = `(function(){var p=[].slice.call(document.querySelectorAll('.page')),i=0,s=0,began=Date.now();
function items(){return p[i].dataset.reveal?[].slice.call(p[i].querySelectorAll('.sl-list li')):[]}
function fit(){var k=Math.min(innerWidth/1280,innerHeight/720);p.forEach(function(e){var sl=e.querySelector('.sl');sl.style.transform='scale('+k+') translate(-640px,-360px)'})}
function time(){var t=Math.floor((Date.now()-began)/1000);document.getElementById('hud').textContent=(i+1)+' / '+p.length+'  ·  '+Math.floor(t/60)+':'+('0'+t%60).slice(-2)}
function draw(move){p.forEach(function(e,n){e.className='page'+(n===i?' on'+(move?' '+e.dataset.move:''):'')});items().forEach(function(li,n){li.classList.toggle('sl-wait',n>=s)});time()}
function next(){if(s<items().length){s++;draw(false)}else if(i<p.length-1){i++;s=0;draw(true)}}
function prev(){if(s>0){s--;draw(false)}else if(i>0){i--;s=items().length;draw(true)}}
addEventListener('keydown',function(e){var k=e.key;if(e.ctrlKey||e.metaKey||e.altKey)return;
if(k==='ArrowRight'||k==='ArrowDown'||k==='PageDown'||k===' '||k==='Enter')next();else if(k==='ArrowLeft'||k==='ArrowUp'||k==='PageUp'||k==='Backspace')prev();
else if(k==='Home'){i=0;s=0;draw(true)}else if(k==='End'){i=p.length-1;s=items().length;draw(true)}else if(k==='n'||k==='N')document.body.classList.toggle('notes');
else if(k==='f'||k==='F'){if(document.fullscreenElement)document.exitFullscreen();else document.documentElement.requestFullscreen()}else return;e.preventDefault()});
addEventListener('click',function(e){if(!e.target.closest('.note'))next()});addEventListener('resize',fit);setInterval(time,1000);fit();draw(false)})();`;

const PRINT_CSS = `
@page{size:1280px 720px;margin:0}
html,body{margin:0;padding:0;-webkit-print-color-adjust:exact;print-color-adjust:exact;font-family:Figtree,system-ui,sans-serif}
.page{width:1280px;height:720px;overflow:hidden;break-after:page}.page:last-child{break-after:auto}
.note{display:none}`;

const HANDOUT_CSS = `
@page{size:794px 1123px;margin:0}
html,body{margin:0;padding:0;-webkit-print-color-adjust:exact;print-color-adjust:exact;font-family:Figtree,system-ui,sans-serif;color:#1d2a21}
.page{width:794px;height:1120px;overflow:hidden;break-after:page;padding:56px 45px;box-sizing:border-box}.page:last-child{break-after:auto}
.frame{width:704px;height:396px;overflow:hidden;border:1px solid #ccc}.frame>.sl{transform:scale(.55);transform-origin:0 0}
.note{white-space:pre-wrap;font-size:15px;line-height:1.55;margin-top:28px}`;

/** mode: 'show' (a page that presents itself), 'print' (one slide per page), 'notes' (slide + notes per page). */
export async function deckHTML(deck, ctx, { title, mode = 'show' } = {}) {
  const [image, fonts] = await Promise.all([pictures(deck, ctx), fontCss()]);
  const slides = deck.slides.filter((s) => !s.skip);
  const pages = slides.map((s, i) => {
    const slide = slideHTML(s, { theme: deck.theme, image, number: deck.numbers ? deck.slides.indexOf(s) + 1 : null });
    const note = `<div class="note">${escapeHtml(s.notes || '')}</div>`;
    if (mode === 'notes') return `<section class="page"><div class="frame">${slide}</div><div class="note"><b>Slide ${i + 1}</b>\n${escapeHtml(s.notes || '')}</div></section>`;
    if (mode === 'print') return `<section class="page">${slide}</section>`;
    return `<section class="page" data-move="${s.transition || deck.transition}"${s.reveal ? ' data-reveal="1"' : ''}>${slide}${note}</section>`;
  }).join('\n');
  const css = mode === 'show' ? PAGE_CSS : mode === 'print' ? PRINT_CSS : HANDOUT_CSS.replace('.note{white', '.page .note{display:block}.note{white');
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title || 'Slides')}</title>
<style>${fonts}${SLIDE_CSS}${css}</style></head>
<body>
${pages}
${mode === 'show' ? `<div id="hud"></div><script>${PLAYER}</script>` : ''}
</body></html>`;
}

/** Prints from a hidden frame, so only the slides are on the paper. */
export async function printDeck(deck, ctx, { title, notes = false } = {}) {
  const html = await deckHTML(deck, ctx, { title, mode: notes ? 'notes' : 'print' });
  document.querySelector('iframe.slides-print')?.remove();
  const frame = Object.assign(document.createElement('iframe'), { className: 'slides-print', title: 'Print preview' });
  frame.style.cssText = 'position:fixed;left:-10000px;top:0;width:1280px;height:720px;border:0';
  await new Promise((resolve) => { frame.onload = resolve; frame.srcdoc = html; document.body.append(frame); });
  const win = frame.contentWindow;
  await win.document.fonts?.ready;
  await Promise.all([...win.document.images].map((i) => i.decode().catch(() => {})));
  win.focus();
  win.print();
}
