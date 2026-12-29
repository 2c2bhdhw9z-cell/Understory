/** One finger flow for each drawing and game app. `node tests/phone/canvas.test.mjs sketch` runs just one. */
import { withOS, PHONE, assert, until, sleep } from '../harness.mjs';

/** Fingers, sent through the browser's own input pipeline. */
async function hands(page) {
  const cdp = await page.context().newCDPSession(page);
  const send = (type, points = []) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
  const between = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  return {
    send,
    // Paced like a real finger: instant moves read as a fling, and Chrome then eats the next tap.
    async drag(from, to, steps = 8) {
      await send('touchStart', [from]);
      for (let i = 1; i <= steps; i++) { await sleep(16); await send('touchMove', [between(from, to, i / steps)]); }
      await sleep(80);
      await send('touchEnd');
    },
    /** Two fingers from [a, b] to [c, d]: apart or together zooms, side by side pans. */
    async two([a, b], [c, d], steps = 8) {
      await send('touchStart', [a]);
      await send('touchStart', [a, b]);
      for (let i = 1; i <= steps; i++) { await sleep(16); await send('touchMove', [between(a, c, i / steps), between(b, d, i / steps)]); }
      await sleep(80);
      await send('touchEnd');
    },
    async tapAt(x, y) { await send('touchStart', [[x, y]]); await send('touchEnd'); },
    async hold(x, y, ms = 800) { await send('touchStart', [[x, y]]); await sleep(ms); await send('touchEnd'); },
  };
}
const unscrolled = (page) => page.evaluate(() => scrollX === 0 && scrollY === 0 && [...document.querySelectorAll('.app-root')].every((e) => e.scrollTop === 0));

const flows = {
  async sketch(os, hand) {
    const { page } = os;
    const win = await os.open('sketch');
    const canvas = win.getByLabel('Drawing');
    await until(async () => (await canvas.boundingBox())?.width > 100, 'a picture to draw on');
    const colourAt = (x, y) => canvas.evaluate((c, [px, py]) => {
      const r = c.getBoundingClientRect();
      return [...c.getContext('2d').getImageData(Math.floor(((px - r.left) * c.width) / r.width), Math.floor(((py - r.top) * c.height) / r.height), 1, 1).data].slice(0, 3).join();
    }, [x, y]);
    const b = await canvas.boundingBox();
    const [x, y] = [b.x + b.width / 2, b.y + b.height / 2];

    await hand.drag([x - 80, y], [x + 80, y]);
    await until(async () => (await colourAt(x, y)) !== '255,255,255', 'a stroke under the finger');
    assert.ok(await unscrolled(page), 'drawing scrolled the page');

    const zoom = win.locator('.sketch-zoom');
    const before = parseInt(await zoom.innerText(), 10);
    await hand.two([[x - 30, y - 40], [x + 30, y - 40]], [[x - 120, y - 40], [x + 120, y - 40]]);
    await until(async () => parseInt(await zoom.innerText(), 10) > before * 2, 'pinch zooms in');
    const wide = await canvas.boundingBox();
    await hand.two([[x - 40, y], [x + 40, y]], [[x - 40, y + 70], [x + 40, y + 70]]);
    await until(async () => (await canvas.boundingBox()).y > wide.y + 50, 'two fingers pan');
    // Neither gesture painted anything: one Undo still empties the history.
    await win.getByRole('button', { name: 'Undo', exact: true }).tap();
    await until(() => win.getByRole('button', { name: 'Undo', exact: true }).isDisabled(), 'the stroke was the only step');
    await zoom.tap();

    await win.getByRole('button', { name: 'Colours and layers' }).tap();
    await win.getByRole('button', { name: 'Colour #c6486f' }).tap();
    await os.shot('phone-sketch-panel');
    await win.getByRole('button', { name: 'Add layer' }).tap();
    await win.getByRole('button', { name: 'Close colours and layers' }).tap();
    await win.getByRole('button', { name: /^Text/ }).tap();
    const c = await canvas.boundingBox();
    await hand.tapAt(c.x + 40, c.y + 40);
    await win.getByLabel('Text to add').fill('MMMM');
    await win.getByRole('button', { name: 'Done' }).tap();
    await until(() => win.getByRole('button', { name: 'Undo', exact: true }).isEnabled(), 'text placed');
    await win.getByRole('button', { name: /^Fill/ }).tap();
    await hand.tapAt(c.x + c.width - 20, c.y + c.height - 20);
    await until(async () => (await colourAt(c.x + c.width - 20, c.y + c.height - 20)) === '198,72,111', 'tap fills');
    await sleep(500);
    await os.shot('phone-sketch-flow');
  },

  async board(os, hand) {
    const { page } = os;
    // A wide board, as made on a computer: it must open readable, not at a tenth of its size.
    const note = (x) => ({ id: 'n' + x, type: 'note', x, y: 0, w: 180, h: 150, text: 'Note ' + x, color: 'sun' });
    await os.api('POST', '/api/db/boards', { name: 'Wide', elements: [note(0), note(900), note(1800)], text: '' });
    const win = await os.open('board');
    const zoom = win.getByRole('button', { name: 'Zoom level' });
    await until(async () => parseInt(await zoom.innerText(), 10) >= 60, 'opens at a readable size');
    const board = async () => {
      const list = (await os.api('GET', '/api/db/boards')).data;
      return (list.docs || list)[0].elements;
    };
    const stage = await win.getByRole('application', { name: 'Whiteboard' }).boundingBox();
    const [x, y] = [stage.x + stage.width / 2, stage.y + stage.height * 0.7];
    await win.getByRole('button', { name: 'Pen', exact: true }).tap();
    await hand.drag([x - 80, y], [x + 80, y + 30]);
    await until(async () => (await board()).some((e) => e.type === 'pen'), 'a line under the finger');
    assert.ok(await unscrolled(page), 'drawing scrolled the page');

    const before = parseInt(await zoom.innerText(), 10);
    await hand.two([[x - 30, y], [x + 30, y]], [[x - 90, y], [x + 90, y]]);
    await until(async () => parseInt(await zoom.innerText(), 10) > before * 2, 'pinch zooms in');
    await hand.two([[x - 40, y], [x + 40, y]], [[x - 40, y - 60], [x + 40, y - 60]]);
    await sleep(600);
    assert.equal((await board()).filter((e) => e.type === 'pen').length, 1, 'gestures drew nothing');

    await win.getByRole('button', { name: 'Zoom to fit everything (Shift+1)' }).tap();
    await win.getByRole('button', { name: 'Sticky note', exact: true }).tap();
    await hand.tapAt(x, y - 120);
    await win.getByLabel('Text on the board').fill('Written by finger');
    await hand.tapAt(x, y + 40);
    await until(async () => (await board()).some((e) => e.text === 'Written by finger'), 'a note typed');
    // Select tool: drag the new note, then hold it for its menu.
    const at = async () => (await board()).find((e) => e.text === 'Written by finger');
    const from = await at();
    await hand.drag([x, y - 120], [x, y - 40]);
    await until(async () => (await at()).y > from.y + 40, 'the note follows the finger');
    await hand.hold(x, y - 40);
    await page.getByRole('menuitem', { name: 'Delete' }).tap();
    await until(async () => !(await at()), 'deleted from the menu');
    await os.shot('phone-board-flow');
  },

  async mycelium(os, hand) {
    const { page } = os;
    const refs = [];
    for (const title of ['Alder', 'Birch', 'Cherry']) {
      const made = (await os.api('POST', '/api/db/notes', { title, body: '' })).data;
      refs.push('doc:notes:' + (made.id || made.doc.id));
    }
    await os.api('POST', '/api/links', { a: refs[0], b: refs[1] });
    const win = await os.open('mycelium');
    const canvas = win.locator('canvas');
    const point = (ref) => canvas.evaluate((c, r) => c.web.pointOf(r), ref);
    const gap = async () => { const [a, b] = [await point(refs[0]), await point(refs[1])]; return Math.hypot(a.x - b.x, a.y - b.y); };
    await until(() => point(refs[1]), 'the web grows');
    await sleep(1500);
    const box = await canvas.boundingBox();
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    const narrow = await gap();
    await hand.two([[x - 30, y + 90], [x + 30, y + 90]], [[x - 75, y + 90], [x + 75, y + 90]]);
    await until(async () => (await gap()) > narrow * 1.6, 'pinch zooms in');
    const before = await point(refs[0]);
    await hand.two([[x - 40, y + 90], [x + 40, y + 90]], [[x - 40, y + 40], [x + 40, y + 40]]);
    await until(async () => (await point(refs[0])).y < before.y - 30, 'two fingers pan');
    assert.ok(await unscrolled(page), 'the page scrolled');
    await win.getByRole('button', { name: 'Fit the whole web' }).tap();
    await sleep(900);

    // Holding a dot gives its menu, and lifting the finger does not open the card as well.
    let p = await point(refs[0]);
    await hand.hold(p.x, p.y);
    await page.getByRole('menuitem', { name: 'Link to…' }).waitFor();
    assert.equal(await win.locator('.mycelium-card').count(), 0);
    await page.getByRole('menuitem', { name: 'Link to…' }).tap();
    await page.getByRole('option', { name: /Cherry/ }).tap();
    await page.locator('.mycelium-two').getByRole('button', { name: 'Link', exact: true }).tap();
    await until(async () => (await os.api('GET', '/api/links')).data.links.length === 2, 'linked from the menu');
    await sleep(900);
    p = await point(refs[1]);
    await hand.tapAt(p.x, p.y);
    await win.locator('.mycelium-card h3', { hasText: 'Birch' }).waitFor();
    await os.shot('phone-mycelium-flow');
  },
};

const only = process.argv.slice(2);
for (const [name, flow] of Object.entries(flows)) {
  if (only.length && !only.includes(name)) continue;
  const viewport = { width: Number(process.env.PHONE_W) || PHONE.viewport.width, height: Number(process.env.PHONE_H) || PHONE.viewport.height };
  await withOS(async (os) => {
    await os.register('pia');
    await flow(os, await hands(os.page));
  }, { ...PHONE, viewport });
  console.log(`phone ${name} ok`);
}
