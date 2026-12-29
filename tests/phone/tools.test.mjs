// One flow per tool app on a phone, by taps only: Sheets, Code, Terminal, Calculator, Clock, Settings, Monitor.
import { withOS, PHONE, assert, until, expectText, sleep } from '../harness.mjs';

/** Real touches through the browser's input pipeline, for dragging and pinching. */
async function touches(page) {
  const cdp = await page.context().newCDPSession(page);
  const send = (type, points = []) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
  const centre = async (locator) => { const b = await locator.boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
  return {
    send,
    centre,
    async drag(from, to) {
      const [[x1, y1], [x2, y2]] = [await centre(from), await centre(to)];
      await send('touchStart', [[x1, y1]]);
      for (let i = 1; i <= 8; i++) { await send('touchMove', [[x1 + ((x2 - x1) * i) / 8, y1 + ((y2 - y1) * i) / 8]]); await sleep(16); }
      await send('touchEnd');
      await sleep(300); // a tap this soon after a swipe would only stop a fling, not click
    },
  };
}

await withOS(async (os) => {
  const { page } = os;
  await os.register('tam');
  const touch = await touches(page);
  const focused = () => page.evaluate(() => document.activeElement.tagName);
  const close = async (win) => { await win.locator('.titlebar [data-act="close"]').tap(); await win.waitFor({ state: 'detached' }); };

  // ---- Sheets: select without the keyboard, type, confirm with the tick, stretch a range by its dot.
  let win = await os.open('sheets');
  await win.getByRole('button', { name: /Blank workbook/ }).tap();
  const cell = (name) => win.locator(`[data-cell="${name}"]`);
  for (const [name, value] of [['B2', '12'], ['B3', '30']]) {
    await cell(name).tap();
    assert.notEqual(await focused(), 'TEXTAREA', 'selecting a cell must not raise the keyboard');
    await cell(name).tap(); // the selected cell again: edit
    await until(async () => (await focused()) === 'TEXTAREA', 'second tap edits');
    await page.keyboard.type(value);
    await win.getByRole('button', { name: 'Enter', exact: true }).tap();
    await expectText(cell(name), value);
  }
  await cell('B2').tap();
  await touch.drag(win.getByRole('button', { name: 'Stretch selection', exact: true }), cell('B3'));
  await expectText(win.getByLabel('Selection summary'), /Sum\s*42/);
  await close(win);

  // ---- Code: new file, type in the editor, run it, find it in the tree.
  win = await os.open('code');
  await win.locator('.code-toolbar').getByRole('button', { name: 'New file' }).tap();
  await page.locator('.modal input').fill('hello.js');
  await page.locator('.modal').getByRole('button', { name: 'Create' }).tap();
  await win.getByRole('tab', { name: /hello\.js/ }).waitFor();
  await win.locator('.cm-content').tap();
  await page.keyboard.type('console.log(6 * 7)');
  await win.getByRole('button', { name: 'Run' }).tap();
  await expectText(win.locator('.code-console'), '42');
  await win.getByRole('button', { name: 'Show or hide the sidebar' }).tap();
  await win.getByRole('treeitem', { name: /hello\.js/ }).waitFor();
  await close(win);

  // ---- Terminal: the key row completes, sends and recalls.
  win = await os.open('terminal');
  const line = win.locator('.terminal-scroll.active .terminal-input');
  await line.tap();
  await page.keyboard.type('ech');
  await win.getByRole('button', { name: 'Tab: complete' }).tap();
  await until(async () => (await line.inputValue()) === 'echo ', 'Tab completes');
  await page.keyboard.type('by-thumb');
  await win.getByRole('button', { name: 'Run command' }).tap();
  await expectText(win.locator('.terminal-scroll.active .terminal-screen'), /\nby-thumb/);
  await win.getByRole('button', { name: 'Earlier command' }).tap();
  assert.equal(await line.inputValue(), 'echo by-thumb');
  await win.getByRole('button', { name: 'Ctrl+C: stop' }).tap();
  assert.equal(await line.inputValue(), '');
  await close(win);

  // ---- Calculator: the keypad without the system keyboard; the graph pinches.
  win = await os.open('calculator');
  for (const key of ['7', 'Multiply', '6', 'Equals']) await win.getByRole('button', { name: key, exact: true }).tap();
  assert.equal(await win.getByLabel('Expression').inputValue(), '42');
  assert.equal(await win.getByLabel('Expression').getAttribute('inputmode'), 'none');
  await win.getByRole('tab', { name: 'Graph' }).tap();
  const plot = win.locator('canvas');
  const scale = async () => Number(await plot.getAttribute('data-scale'));
  await until(async () => (await plot.boundingBox()).width > 200, 'the plot to be drawn');
  const before = await scale();
  const [x, y] = await touch.centre(plot);
  await touch.send('touchStart', [[x - 30, y]]);
  await touch.send('touchStart', [[x - 30, y], [x + 30, y]]);
  for (let i = 1; i <= 6; i++) await touch.send('touchMove', [[x - 30 - i * 10, y], [x + 30 + i * 10, y]]);
  await touch.send('touchEnd');
  await until(async () => (await scale()) > before * 2, 'pinch zooms in');
  await close(win);

  // ---- Clock: add an alarm and start a timer.
  win = await os.open('clock');
  await win.getByRole('tab', { name: 'Alarms' }).tap();
  await win.getByLabel('Alarm time').fill('07:45');
  await win.getByLabel('Alarm label').fill('Water the fern');
  await win.getByRole('button', { name: 'Add alarm' }).tap();
  await win.locator('.clock-alarm', { hasText: 'Water the fern' }).waitFor();
  await win.getByRole('tab', { name: 'Timers' }).tap();
  await win.getByRole('button', { name: '3 min tea', exact: true }).tap();
  await win.locator('.clock-timer', { hasText: '3 min tea' }).waitFor();
  await close(win);

  // ---- Settings: change section and theme.
  win = await os.open('settings');
  await win.getByRole('radio', { name: 'Mist' }).tap();
  await until(() => page.evaluate(() => document.documentElement.dataset.theme === 'light'), 'light theme');
  await win.locator('.settings-nav').getByTitle('Storage').tap();
  await win.getByRole('heading', { name: 'Files by kind' }).waitFor();
  await close(win);

  // ---- Monitor: read one check from the graph by tapping it, and save the report.
  win = await os.open('monitor');
  await win.locator('.monitor-hit').last().tap();
  await expectText(win.locator('.monitor-picked'), / at /);
  await win.getByRole('button', { name: 'Save report' }).tap();
  await page.locator('.toast', { hasText: 'System report' }).waitFor();
  await os.shot('phone-tools');
}, PHONE);
console.log('phone tools ok');
