import { withOS, assert, sleep, until, expectText } from '../harness.mjs';

const foundOf = async (os) => (await os.api('GET', '/api/prefs/guide')).data.found || {};
const has = (os, id) => until(async () => !!(await foundOf(os))[id], `discovery ${id}`);

await withOS(async (os) => {
  await os.register('ada');
  const page = os.page;
  const win = await os.open('guide');
  await win.getByRole('button', { name: 'Maximize' }).click().catch(() => {});
  await win.getByRole('heading', { name: 'Your grove' }).waitFor();
  await sleep(900);
  await os.shot('guide-empty');
  assert.deepEqual(Object.keys(await foundOf(os)), []);

  // the garden chapter really plants things
  await win.getByRole('button', { name: /^The Garden/ }).click();
  await win.getByRole('button', { name: 'Plant a note' }).click();
  await os.type(page.getByRole('dialog').getByRole('textbox'), 'Fern notes', 20);
  await page.getByRole('button', { name: 'Plant it' }).click();
  await has(os, 'note');
  assert.equal((await os.api('GET', '/api/db/notes')).data[0].title, 'Fern notes');
  await win.getByRole('button', { name: 'Set a task' }).first().click();
  await page.getByRole('dialog').getByRole('textbox').fill('Water the ferns');
  await page.getByRole('button', { name: 'Add it' }).click();
  await has(os, 'task');
  await sleep(700);
  await os.shot('guide-garden');

  // done elsewhere: finishing a task ticks by itself
  const task = (await os.api('GET', '/api/db/tasks')).data[0];
  await page.evaluate(async (id) => { const { collection } = await import('/core/data.js'); await collection('tasks').update(id, { done: true, doneAt: Date.now() }); }, task.id);
  await has(os, 'done');

  // forage, with the example typed in
  await win.getByRole('button', { name: /^Forage/ }).click();
  await win.getByRole('button', { name: 'Try a sum: 17 * 23' }).click();
  await expectText(page.locator('.palette'), '391');
  await sleep(1200);
  await has(os, 'forage');
  await page.keyboard.press('Escape');
  await win.getByRole('button', { name: 'Convert 5 km to miles' }).click();
  await expectText(page.locator('.palette'), '3.1');
  await page.keyboard.press('Escape');

  // clearings, canopy, snap
  await win.getByRole('button', { name: /^Clearings/ }).click();
  await win.getByRole('button', { name: 'Carry this guide to another clearing' }).click();
  await until(async () => (await page.locator('.clearing.active').getAttribute('data-clearing')) === '2', 'clearing 2');
  await win.waitFor();
  await has(os, 'clearing');
  await win.getByRole('button', { name: 'Open the Canopy view' }).click();
  await page.locator('.canopy').waitFor();
  await has(os, 'canopy');
  await page.keyboard.press('Escape');
  await win.getByRole('button', { name: 'Snap this guide left' }).click();
  await has(os, 'snap');
  await sleep(300);
  await os.shot('guide-snapped');
  await win.getByRole('button', { name: 'Maximize it' }).click();

  // shortcuts and all apps
  await win.getByRole('button', { name: /^Shortcuts/ }).click();
  await win.getByRole('button', { name: 'Show every shortcut' }).click();
  await has(os, 'shortcuts');
  await page.keyboard.press('Escape');
  await win.getByRole('button', { name: 'Show all apps' }).click();
  await has(os, 'launcher');
  await page.keyboard.press('Escape');

  // tie a root from the guide
  await win.getByRole('button', { name: /^Roots/ }).click();
  await win.getByLabel('First thing').selectOption({ label: 'Note: Fern notes' });
  await win.getByLabel('Second thing').selectOption({ label: 'Task: Water the ferns' });
  await win.getByRole('button', { name: 'Tie them' }).click();
  await has(os, 'root');
  assert.equal((await os.api('GET', '/api/links')).data.links.length, 1);
  await os.shot('guide-roots');

  // grow a ring with a postcard
  await win.getByRole('button', { name: /^Rings/ }).click();
  for (const line of ['The moss was soft today.', 'Remember to rest.']) {
    await os.type(win.getByLabel('A line for your future self'), line, 15);
    await win.getByRole('button', { name: 'Save the line' }).click();
    await expectText(win.locator('.guide-card').first(), line);
  }
  await win.getByRole('button', { name: 'Ring 1' }).click();
  await expectText(win.getByLabel('Older version'), 'The moss was soft today.');
  await has(os, 'version');
  await os.shot('guide-rings');

  // make it yours
  await win.getByRole('button', { name: /^Make it yours/ }).click();
  await win.getByRole('button', { name: 'Accent: amber' }).click();
  await win.getByRole('button', { name: 'Mist (light)' }).click();
  await has(os, 'look');
  await sleep(500);
  await os.shot('guide-looks-light');

  // lock and come back
  await win.getByRole('button', { name: 'Lock the screen' }).click();
  await page.getByLabel('Password').fill('secret1');
  await page.getByLabel('Password').press('Enter');
  await has(os, 'lock');

  // discoveries keep ticking with the guide closed
  await win.getByRole('button', { name: 'Close', exact: true }).click();
  await os.open('sheets');
  await page.evaluate(async () => { const { fs } = await import('/core/data.js'); await fs.write('/Documents/Seeds.sheet', '{}'); await fs.trash('/Documents/Seeds.sheet'); });
  await has(os, 'compost');
  await expectText(page.locator('.toasts'), 'Field Guide');

  const again = await os.open('guide');
  await again.getByRole('button', { name: /^Your grove/ }).click();
  await sleep(1200);
  await os.shot('guide-grove-light');
  await os.api('PATCH', '/api/settings', { theme: 'dark', accent: 'moss' });
  await page.reload();
  const back = page.locator('.window[data-app="guide"]');
  await back.getByRole('heading', { name: 'Your grove' }).waitFor();
  const count = Object.keys(await foundOf(os)).length;
  assert.ok(count >= 13, `found ${count}`);
  assert.equal(Number(await back.getByRole('progressbar').getAttribute('aria-valuenow')), count);
  await sleep(1200);
  await os.shot('guide-grove');
  await back.locator('.guide-plot.unfound').first().click();
  await back.getByRole('button', { name: /^All discoveries/ }).click();
  await os.shot('guide-all');
  await back.getByRole('button', { name: /^The apps/ }).click();
  await back.getByRole('button', { name: 'Open Tasks' }).click();
  await page.locator('.window[data-app="tasks"]').waitFor();
  await page.locator('.window[data-app="tasks"]').getByRole('button', { name: 'Close', exact: true }).click();
  await page.evaluate(() => { const w = document.querySelector('.window[data-app="guide"]'); w.classList.remove('maximized'); w.style.width = '520px'; w.style.height = '560px'; w.style.left = '40px'; w.style.top = '20px'; });
  await back.getByRole('button', { name: /^Your grove/ }).click();
  await sleep(600);
  await os.shot('guide-narrow');
  console.log('guide ok', count);
});

// the desktop button, a plant in the Garden and a Terminal command
await withOS(async (os) => {
  await os.register('ada');
  const page = os.page;
  // guide: desktop button, garden plant, terminal
  const guide = await os.open('guide');
  await guide.getByRole('button', { name: /^The Garden/ }).click();
  await guide.getByRole('button', { name: 'Plant a note' }).click();
  await page.getByRole('dialog').getByRole('textbox').fill('Seed');
  await page.keyboard.press('Enter');
  await guide.getByRole('button', { name: 'Show me the desktop' }).click();
  await guide.waitFor({ state: 'hidden' });
  await page.locator('.garden-plant').first().waitFor();
  while (await page.locator('.toast button[title="Dismiss"]').count()) await page.locator('.toast button[title="Dismiss"]').first().click().catch(() => {});
  await page.locator('.garden-plant').first().click();
  await until(async () => !!(await foundOf(os)).plant, 'plant discovery');
  const term = await os.open('terminal');
  await term.locator('input, textarea').last().click();
  await page.keyboard.type('ls', { delay: 40 });
  await page.keyboard.press('Enter');
  await until(async () => !!(await foundOf(os)).terminal, 'terminal discovery');
  console.log('guide edges ok');
});

// every "Try it" button does something and breaks nothing
await withOS(async (os) => {
  await os.register('ada');
  const page = os.page;
  let guide = await os.open('guide');
  await guide.getByRole('button', { name: /^All discoveries/ }).click();
  const names = await guide.locator('button[title^="Try it: "]').evaluateAll((all) => all.map((b) => b.title));
  assert.ok(names.length >= 20, `only ${names.length} buttons`);
  const before = () => page.evaluate(() => JSON.stringify([document.querySelectorAll('.window:not(.hidden)').length, document.querySelectorAll('.window.snapped').length,
    [...document.querySelectorAll('.chrome > *')].map((e) => e.className), !!document.querySelector('.modal-back'), document.body.className,
    document.querySelector('.clearing.active')?.dataset.clearing, document.querySelector('.guide-main h2')?.textContent]));
  const dead = [];
  for (const name of names) {
    const was = await before();
    await guide.locator(`button[title="${name}"]`).click();
    await until(async () => (await before()) !== was, name, 3000).catch(() => dead.push(name));
    // put the desk back the way it was
    if (await page.locator('body.locked').count()) { await page.getByLabel('Password').fill('secret1'); await page.getByLabel('Password').press('Enter'); await page.locator('.dock').waitFor(); }
    if (await page.locator('.modal-back').count()) await page.keyboard.press('Escape');
    if (await page.locator('.chrome .palette, .chrome .canopy, .chrome .sheet-back, .chrome .launcher').count()) await page.keyboard.press('Escape');
    await page.evaluate(async () => {
      const close = (w) => w.querySelector('[title^="Close"]')?.click();
      document.querySelectorAll('.window:not([data-app="guide"])').forEach(close);
    });
    await page.locator('.clearing[data-clearing="1"]').click();
    if (!(await page.locator('.window[data-app="guide"]:visible').count())) guide = await os.open('guide');
    if (await page.locator('.window[data-app="guide"].snapped').count()) await page.keyboard.press('Alt+ArrowDown');
    await guide.getByRole('button', { name: /^All discoveries/ }).click();
  }
  assert.deepEqual(dead, []);
  await guide.getByRole('button', { name: /^Your grove/ }).click();
  await guide.getByRole('button', { name: 'Surprise me' }).click();
  await page.locator('.toast').filter({ has: page.getByRole('button', { name: 'Try it' }) }).last().waitFor();
  console.log('guide buttons ok', names.length);
});

// the buttons in the guide's messages
await withOS(async (os) => {
  await os.register('ada');
  const page = os.page;
  const guide = await os.open('guide');
  await guide.getByRole('button', { name: /^The Garden/ }).click();
  await guide.getByRole('button', { name: 'Show me the desktop' }).click();
  await guide.waitFor({ state: 'hidden' });
  await page.getByRole('button', { name: 'Bring back' }).click();
  await guide.waitFor({ state: 'visible' });
  await guide.getByRole('button', { name: /^Clearings/ }).click();
  await guide.getByRole('button', { name: 'Carry this guide to another clearing' }).click();
  await until(async () => (await page.locator('.clearing.active').getAttribute('data-clearing')) === '2', 'there');
  await page.getByRole('button', { name: 'Walk back' }).click();
  await until(async () => (await page.locator('.clearing.active').getAttribute('data-clearing')) === '1', 'back');
  await page.locator('.clearing[data-clearing="2"]').click();
  await guide.getByRole('button', { name: /^The Garden/ }).click();
  await guide.getByRole('button', { name: 'Plant a note' }).click();
  await page.getByRole('dialog').getByRole('textbox').fill('Toast note');
  await page.getByRole('button', { name: 'Plant it' }).click();
  await page.locator('.toast', { hasText: 'fern' }).getByRole('button', { name: 'Open' }).click();
  await page.locator('.window[data-app="notes"]').waitFor();
  await page.getByRole('button', { name: 'See your grove' }).last().click();
  await guide.getByRole('heading', { name: 'Your grove' }).waitFor();
  console.log('guide message buttons ok');
});
