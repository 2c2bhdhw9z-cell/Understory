import { withOS, expectText, assert, until, sleep } from '../harness.mjs';

const iso = (ago) => { const d = new Date(); d.setDate(d.getDate() - ago); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

await withOS(async (os) => {
  const { page } = os;
  await os.register('ada');
  const win = await os.open('rings');

  // An honest empty state that offers a first note.
  await win.getByRole('heading', { name: 'No rings yet' }).waitFor();
  await os.shot('rings-empty');
  await win.getByRole('button', { name: 'Write a first note' }).click();
  const notes = page.locator('.window[data-app="notes"]');
  await notes.getByLabel('Title').waitFor();
  await os.type(notes.getByLabel('Title'), 'Moss on the north side');
  await until(async () => (await os.api('GET', '/api/db/notes')).data[0]?.title === 'Moss on the north side', 'note saved');
  await notes.getByRole('button', { name: 'Close', exact: true }).click();
  await win.getByRole('img', { name: /Tree rings/ }).waitFor();

  // Some history: habit check-ins and finished tasks on earlier days, a journal entry a week ago.
  const days = {};
  for (const ago of [1, 2, 3, 5, 6, 7, 9, 12, 13, 18, 25, 40, 60]) days[iso(ago)] = true;
  await os.api('POST', '/api/db/habits', { name: 'Water the ferns', color: '#26a88d', days, target: 5, archived: false });
  await os.api('POST', '/api/db/habits', { name: 'Walk', color: '#26a88d', days: { [iso(1)]: true, [iso(2)]: true, [iso(7)]: true, [iso(12)]: true }, target: 3, archived: false });
  for (const [i, ago] of [1, 1, 3, 9, 9, 9, 18].entries()) {
    await os.api('POST', '/api/db/tasks', { title: `Finished chore ${i + 1}`, notes: '', done: true, doneAt: Date.now() - ago * 86400_000, priority: 0, list: '', tags: [], subtasks: [] });
  }
  await os.api('POST', '/api/db/journal', { date: iso(7), body: 'Planted a row of hazel.', mood: 4, tags: [] });
  await os.api('POST', '/api/db/events', { title: 'Seed swap', date: iso(7), start: '10:00', end: '11:00', allDay: false });
  await os.api('PUT', '/api/fs/write?path=/Documents/plan.md', { a: 1 });
  await page.reload();
  await win.getByRole('img', { name: /Tree rings/ }).waitFor();
  await sleep(300);
  await os.shot('rings-month');

  // Hover shows the day; click opens its panel; items open.
  const svg = win.locator('.rings-svg');
  const box = await svg.boundingBox();
  const size = Math.min(box.width, box.height);
  const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await page.mouse.move(centre.x, centre.y - size * 0.415);
  await win.locator('.rings-tip').waitFor();
  await expectText(win.locator('.rings-tip'), 'Click to open the day');
  await os.shot('rings-hover');
  await page.mouse.click(centre.x, centre.y - size * 0.415);
  await win.locator('.rings-day').waitFor();
  await expectText(win.locator('.rings-day h3'), 'Today');
  await expectText(win.locator('.rings-day'), 'Moss on the north side');
  await os.shot('rings-day');
  await win.getByRole('button', { name: 'Previous day' }).click();
  await expectText(win.locator('.rings-day'), 'Water the ferns');
  await win.locator('.rings-svg').focus();
  await page.keyboard.press('ArrowRight');
  await expectText(win.locator('.rings-day h3'), 'Today');
  await win.locator('.rings-day .rings-item', { hasText: 'Moss on the north side' }).click();
  await expectText(notes.getByLabel('Title'), 'Moss on the north side');
  await notes.getByRole('button', { name: 'Close', exact: true }).click();
  await win.getByRole('button', { name: 'Close day' }).click();

  // Ranges, highlight, on this day.
  await expectText(win.locator('.rings-stats'), 'One week ago');
  await win.getByRole('tab', { name: 'Week' }).click();
  await sleep(200);
  await os.shot('rings-week');
  await win.getByRole('tab', { name: 'Quarter' }).click();
  await sleep(200);
  await os.shot('rings-quarter');
  await win.getByRole('button', { name: /^Habits/ }).click();
  await win.getByRole('tab', { name: 'Month' }).click();

  // Save the picture to Pictures, both kinds.
  await win.getByRole('button', { name: 'Save PNG' }).click();
  await until(async () => (await os.api('GET', '/api/fs/list?path=/Pictures')).data.some((f) => f.name.endsWith('.png') && f.size > 20000), 'png saved');
  await win.getByRole('button', { name: 'Save SVG' }).click();
  await until(async () => (await os.api('GET', '/api/fs/list?path=/Pictures')).data.some((f) => f.name.endsWith('.svg')), 'svg saved');

  // Timeline: filters and search.
  await win.getByRole('tab', { name: 'Timeline' }).click();
  await win.locator('.rings-timeline').waitFor();
  await win.locator('.rings-filters').getByRole('button', { name: /^Tasks/ }).click();
  assert.equal(await win.locator('.rings-timeline .rings-item', { hasText: 'Water the ferns' }).count(), 0);
  await win.locator('.rings-filters').getByRole('button', { name: /^All apps/ }).click();
  await os.type(win.getByRole('textbox', { name: 'Search activity' }), 'chore 4');
  await until(async () => (await win.locator('.rings-timeline .rings-item').count()) === 2, 'search narrows');
  await os.shot('rings-timeline');
  await win.getByRole('button', { name: 'Clear search' }).click();
  await win.getByRole('tab', { name: 'Trunk' }).click();

  // Light theme and a narrow window.
  await os.api('PATCH', '/api/settings', { theme: 'light' });
  await page.reload();
  await win.getByRole('img', { name: /Tree rings/ }).waitFor();
  await sleep(300);
  await os.shot('rings-light');
  await page.evaluate(() => { const w = document.querySelector('.window[data-app="rings"]'); w.style.width = '520px'; });
  await sleep(300);
  await os.shot('rings-narrow');
});
console.log('rings ok');
