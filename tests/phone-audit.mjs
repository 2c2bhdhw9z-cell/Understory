/**
 * Opens apps on an emulated phone, saves screenshots and lists layout problems.
 *   node tests/phone-audit.mjs                 every app
 *   node tests/phone-audit.mjs notes tasks     only these
 * Screenshots: tests/shots/phone-<app>.png (demo data).  Landscape: PHONE_W=780 PHONE_H=360.
 */
import { withOS, PHONE, sleep } from './harness.mjs';

const only = process.argv.slice(2);
const viewport = { width: Number(process.env.PHONE_W) || PHONE.viewport.width, height: Number(process.env.PHONE_H) || PHONE.viewport.height };

/** Runs in the page: what a finger cannot reach or read in this window. */
function inspect(id) {
  const win = [...document.querySelectorAll(`.window[data-app="${id}"]`)].at(-1);
  if (!win) return ['window did not open'];
  const issues = [];
  const name = (e) => `${e.tagName.toLowerCase()}${e.className && typeof e.className === 'string' ? '.' + e.className.trim().split(/\s+/).slice(0, 2).join('.') : ''} "${(e.getAttribute('aria-label') || e.title || e.innerText || e.placeholder || '').trim().slice(0, 24)}"`;
  const scrollers = (e) => { const out = []; for (let p = e.parentElement; p && p !== win; p = p.parentElement) { const s = getComputedStyle(p); if (/(auto|scroll|hidden|clip)/.test(s.overflow + s.overflowX + s.overflowY)) out.push(p); } return out; };
  const root = win.querySelector('.app-root');
  if (root && root.scrollWidth > root.clientWidth + 1) issues.push(`app is ${root.scrollWidth}px wide in a ${root.clientWidth}px window`);
  const controls = [...win.querySelectorAll('button, input:not([type=hidden]):not([type=file]), select, textarea, a[href], [role=button], [role=tab]')];
  for (const e of controls) {
    const r = e.getBoundingClientRect();
    const s = getComputedStyle(e);
    if (!r.width || !r.height || s.visibility === 'hidden' || Number(s.opacity) === 0) continue;
    const boxes = scrollers(e);
    const canScrollX = boxes.some((p) => /(auto|scroll)/.test(getComputedStyle(p).overflowX) && p.scrollWidth > p.clientWidth + 1);
    if ((r.right > innerWidth + 1 || r.left < -1) && !canScrollX) { issues.push(`off screen sideways: ${name(e)}`); continue; }
    const x = r.left + r.width / 2;
    const y = r.top + r.height / 2;
    const clipped = boxes.some((p) => { const b = p.getBoundingClientRect(); return x < b.left || x > b.right || y < b.top || y > b.bottom; });
    if (clipped) {
      const stuck = boxes.find((p) => { const b = p.getBoundingClientRect(); const o = getComputedStyle(p); return (x < b.left || x > b.right) ? !/(auto|scroll)/.test(o.overflowX) : (y < b.top || y > b.bottom) && !/(auto|scroll)/.test(o.overflowY); });
      if (stuck) issues.push(`cut off and cannot scroll to it: ${name(e)}`);
      continue;
    }
    if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) continue;
    const top = document.elementFromPoint(x, y);
    if (top && top !== e && !e.contains(top) && !top.closest('.toasts, .tour') && !(top.closest('label') && top.closest('label').contains(e))) issues.push(`covered: ${name(e)} by ${name(top)}`);
  }
  for (const e of win.querySelectorAll('input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=color]), textarea, select')) {
    if (e.getBoundingClientRect().width && parseFloat(getComputedStyle(e).fontSize) < 16) issues.push(`iOS will zoom into: ${name(e)} (${getComputedStyle(e).fontSize})`);
  }
  return [...new Set(issues)].slice(0, 14);
}

await withOS(async (os) => {
  const { page } = os;
  await page.goto(os.base);
  await page.getByRole('button', { name: 'Explore with the demo account' }).tap();
  await page.locator('.dock').waitFor();
  await page.getByRole('button', { name: 'Skip' }).tap().catch(() => {});
  const apps = (await os.api('GET', '/api/apps')).data.map((a) => a.id).filter((id) => !only.length || only.includes(id));
  for (const id of apps) {
    await os.open(id);
    await sleep(900);
    const issues = await page.evaluate(inspect, id);
    await os.shot(`phone-${id}`);
    console.log(`${id}: ${issues.length ? '\n   ' + issues.join('\n   ') : 'ok'}`);
    await page.evaluate((i) => document.querySelector(`.window[data-app="${i}"] [data-act="close"]`)?.click(), id);
    await sleep(150);
  }
  os.errors.length && console.log('BROWSER ERRORS:', os.errors.slice(0, 6));
  os.errors.length = 0;
}, { ...PHONE, viewport });
