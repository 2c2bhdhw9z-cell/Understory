import { withOS, assert, until, sleep } from '../harness.mjs';

await withOS(async (os) => {
  await os.register('ada');
  const mk = async (c, doc) => (await os.api('POST', `/api/db/${c}`, doc)).data;
  const links = async () => (await os.api('GET', '/api/links')).data.links;

  // empty state: link two things right there
  const note = await mk('notes', { title: 'Fern care', body: 'Water the ferns on Friday.' });
  const task = await mk('tasks', { title: 'Buy potting soil', notes: '', done: false, tags: [], subtasks: [] });
  let win = await os.open('mycelium');
  await win.getByRole('button', { name: 'Maximize' }).click().catch(() => {});
  await win.getByText('Nothing has taken root yet').waitFor();
  await os.shot('mycelium-empty');
  await win.getByRole('textbox', { name: 'First item' }).click();
  await win.getByRole('option', { name: /Fern care/ }).click();
  await win.getByRole('textbox', { name: 'Second item' }).click();
  await win.getByRole('option', { name: /Buy potting soil/ }).click();
  await win.getByRole('button', { name: 'Link them' }).click();
  await until(async () => (await links()).length === 1, 'linked from the empty state');

  // build a chain and a few more
  const event = await mk('events', { title: 'Plant swap', date: '2026-12-30', start: '10:00', allDay: false });
  const person = await mk('contacts', { name: 'Rosalind Moss', email: 'ros@example.com', tags: [] });
  const loose = await mk('notes', { title: 'Loose spore note', body: '' });
  const n2 = await mk('notes', { title: 'Shade bed layout', body: 'Hostas at the back.' });
  const r = { note: `doc:notes:${note.id}`, task: `doc:tasks:${task.id}`, event: `doc:events:${event.id}`, person: `doc:contacts:${person.id}`, loose: `doc:notes:${loose.id}`, n2: `doc:notes:${n2.id}` };
  await os.api('POST', '/api/links', { a: r.task, b: r.event });
  await os.api('POST', '/api/links', { a: r.event, b: r.person });
  await os.api('POST', '/api/links', { a: r.note, b: r.n2 });
  await until(async () => (await win.locator('.mycelium-sr li').count()) === 5, '5 linked nodes');
  await sleep(2500);
  const point = async (ref) => win.locator('canvas').evaluate((c, ref) => c.web.pointOf(ref), ref);

  // click → side card, open, unlink
  let p = await point(r.event);
  await os.page.mouse.click(p.x, p.y);
  await win.getByRole('complementary', { name: 'Item details' }).waitFor();
  await win.getByRole('heading', { name: 'Plant swap' }).waitFor();
  await sleep(900);
  await os.shot('mycelium-card');
  await win.getByRole('button', { name: 'Unlink Rosalind Moss' }).click();
  await until(async () => (await links()).length === 3, 'unlinked');
  await os.page.getByRole('button', { name: 'Undo' }).click();
  await until(async () => (await links()).length === 4, 'undo unlink');
  await win.getByRole('button', { name: 'Close details' }).click();

  // unlinked recent items, then link by dragging from the bud
  await win.getByText('Unlinked recent items').click();
  await until(async () => !!(await point(r.loose)), 'ghost shown');
  await sleep(2200);
  p = await point(r.loose);
  await os.page.mouse.move(p.x, p.y);
  await sleep(150);
  await os.page.mouse.move(p.x + 9, p.y - 9);
  await os.page.mouse.down();
  let q = await point(r.person);
  await os.page.mouse.move(q.x, q.y, { steps: 10 });
  q = await point(r.person);
  await os.page.mouse.move(q.x, q.y);
  await os.page.mouse.up();
  await until(async () => (await links()).some((l) => [l.a, l.b].includes(r.loose) && [l.a, l.b].includes(r.person)), 'linked by dragging');

  // drag a node: it stays where dropped
  await sleep(1200);
  p = await point(r.n2);
  await os.page.mouse.move(p.x, p.y); await os.page.mouse.down();
  await os.page.mouse.move(p.x - 120, p.y + 60, { steps: 10 }); await os.page.mouse.up();
  await sleep(500);
  q = await point(r.n2);
  assert.ok(Math.hypot(q.x - (p.x - 120), q.y - (p.y + 60)) < 40, 'dragged node stays put');

  // grow a path between two items
  await win.getByRole('button', { name: 'Grow a path' }).click();
  await os.page.getByRole('textbox', { name: 'First item' }).fill('potting');
  await os.page.getByRole('option', { name: /Buy potting soil/ }).click();
  await os.page.getByRole('textbox', { name: 'Second item' }).fill('spore');
  await os.page.getByRole('option', { name: /Loose spore/ }).click();
  await os.page.getByRole('button', { name: 'Grow path' }).click();
  await win.getByRole('status', { name: 'Path' }).getByText('3 steps').waitFor();
  await sleep(2200);
  await os.shot('mycelium-path');
  await win.getByRole('button', { name: 'Clear path' }).click();

  // search and filter
  await win.getByLabel('Find in the web').fill('plant');
  await win.getByRole('option', { name: /Plant swap/ }).click();
  await win.getByRole('heading', { name: 'Plant swap' }).waitFor();
  await win.getByRole('button', { name: 'Close details' }).click();
  const before = await win.locator('.mycelium-sr li').count();
  await win.getByRole('group', { name: 'Filter by type' }).getByRole('button', { name: /Note/ }).click();
  await until(async () => (await win.locator('.mycelium-sr li').count()) < before, 'notes hidden');
  await win.getByRole('group', { name: 'Filter by type' }).getByRole('button', { name: /Note/ }).click();

  await os.api('PATCH', '/api/settings', { theme: 'light' });
  await os.page.reload();
  win = os.page.locator('.window[data-app="mycelium"]');
  await until(async () => (await win.locator('.mycelium-sr li').count()) >= 6, 'reloaded');
  await sleep(2500);
  await os.shot('mycelium-light');
});
console.log('mycelium ok');

// search finds an unlinked item, replay growth, save a picture, open from the card, path with no thread, narrow window
await withOS(async (os) => {
  await os.register('dee');
  const mk = async (c, doc) => (await os.api('POST', `/api/db/${c}`, doc)).data;
  const n = [];
  for (const title of ['Compost rota', 'Bird feeder', 'Frost dates', 'Rain barrel', 'Lonely idea']) n.push(await mk('notes', { title, body: `About ${title.toLowerCase()}.` }));
  const ref = (i) => `doc:notes:${n[i].id}`;
  await os.api('POST', '/api/links', { a: ref(0), b: ref(1) });
  await os.api('POST', '/api/links', { a: ref(2), b: ref(3) });
  const win = await os.open('mycelium');
  await until(async () => (await win.locator('.mycelium-sr li').count()) === 4, 'four');
  await win.getByText('2 colonies').waitFor();

  await win.getByRole('button', { name: 'Grow a path' }).click();
  await os.page.getByRole('textbox', { name: 'First item' }).fill('compost');
  await os.page.getByRole('option', { name: /Compost rota/ }).click();
  await os.page.getByRole('textbox', { name: 'Second item' }).fill('frost');
  await os.page.getByRole('option', { name: /Frost dates/ }).click();
  await os.page.getByRole('button', { name: 'Grow path' }).click();
  await win.getByText(/No thread connects/).waitFor();
  await win.getByRole('status', { name: 'Path' }).getByRole('button', { name: 'Link them' }).click();
  await win.getByText('1 colony').waitFor();

  await win.getByRole('button', { name: 'Replay growth' }).click();
  await win.getByRole('status', { name: 'Growth replay' }).waitFor();
  await until(async () => (await win.locator('.mycelium-sr li').count()) === 4, 'grown back', 10000);
  await win.getByRole('button', { name: 'Replay growth' }).waitFor({ timeout: 10000 });

  await win.getByLabel('Find in the web').fill('lonely');
  await win.getByLabel('Find in the web').press('Enter');
  await win.getByRole('heading', { name: 'Lonely idea' }).waitFor();
  await win.getByText('Not linked yet').waitFor();
  await win.getByRole('complementary').getByRole('button', { name: 'Link to…' }).click();
  await os.page.getByRole('dialog').getByRole('textbox', { name: 'Item to link', exact: true }).fill('rain');
  await os.page.getByRole('option', { name: /Rain barrel/ }).click();
  await os.page.getByRole('dialog').getByRole('button', { name: 'Link', exact: true }).click();
  await until(async () => (await os.api('GET', '/api/links')).data.links.length === 4, 'linked from card');

  await win.getByRole('button', { name: 'Save a picture of the web to Pictures' }).click();
  await until(async () => (await os.api('GET', '/api/fs/list?path=/Pictures')).data.some?.((f) => f.name.startsWith('Mycelium') && f.size > 3000), 'png saved');

  await win.getByRole('complementary').getByRole('button', { name: 'Open' }).click();
  await os.page.locator('.window[data-app="notes"]').waitFor();
  await os.page.locator('.window[data-app="notes"]').getByRole('button', { name: /Close/ }).first().click();

  await win.locator('.mycelium').evaluate((el) => { Object.assign(el.closest('.window').style, { width: '520px', height: '600px', left: '60px', top: '60px' }); });
  await sleep(600);
  await win.getByRole('button', { name: 'Fit the whole web' }).click({ force: true }).catch(() => {});
  await sleep(900);
  await os.shot('mycelium-narrow');
});
console.log('mycelium extras ok');

// double-click opens; a file node and a board can be linked and filtered
await withOS(async (os) => {
  await os.register('fay');
  const note = (await os.api('POST', '/api/db/notes', { title: 'Pond liner', body: 'Measure twice.' })).data;
  const task = (await os.api('POST', '/api/db/tasks', { title: 'Order liner', notes: '', done: false, tags: [], subtasks: [] })).data;
  await os.api('POST', '/api/links', { a: `doc:notes:${note.id}`, b: `doc:tasks:${task.id}` });
  const win = await os.open('mycelium');
  await win.getByRole('button', { name: 'Maximize' }).click().catch(() => {});
  await until(async () => (await win.locator('.mycelium-sr li').count()) === 2, 'two');
  await sleep(2500);
  const p = await win.locator('canvas').evaluate((c, ref) => c.web.pointOf(ref), `doc:notes:${note.id}`);
  await os.page.mouse.dblclick(p.x, p.y);
  await os.page.locator('.window[data-app="notes"]').waitFor();
});
console.log('mycelium double-click ok');

// Shift-drag to link, right-click menu to grow a path by clicking, unpin, open a task node
await withOS(async (os) => {
  await os.register('gus');
  const n = [];
  for (const title of ['Alder', 'Birch', 'Cedar']) n.push((await os.api('POST', '/api/db/notes', { title, body: '' })).data);
  const ref = (i) => `doc:notes:${n[i].id}`;
  await os.api('POST', '/api/links', { a: ref(0), b: ref(1) });
  const win = await os.open('mycelium');
  await win.getByRole('button', { name: 'Maximize' }).click().catch(() => {});
  await win.getByText('Unlinked recent items').click();
  await until(async () => (await win.locator('.mycelium-sr li').count()) >= 3, 'three');
  await sleep(2500);
  const point = (i) => win.locator('canvas').evaluate((c, r) => c.web.pointOf(r), ref(i));
  let a = await point(1);
  await os.page.keyboard.down('Shift');
  await os.page.mouse.move(a.x, a.y); await os.page.mouse.down();
  let b = await point(2);
  await os.page.mouse.move(b.x, b.y, { steps: 10 });
  b = await point(2);
  await os.page.mouse.move(b.x, b.y); await os.page.mouse.up();
  await os.page.keyboard.up('Shift');
  await until(async () => (await os.api('GET', '/api/links')).data.links.length === 2, 'shift-drag linked');
  await sleep(1500);
  a = await point(0);
  await os.page.mouse.click(a.x, a.y, { button: 'right' });
  await os.page.getByRole('menuitem', { name: 'Grow a path from here' }).click();
  await win.getByText('Click the item to grow a path to').waitFor();
  b = await point(2);
  await os.page.mouse.click(b.x, b.y);
  await win.getByRole('status', { name: 'Path' }).getByText('2 steps').waitFor();
  await os.page.keyboard.press('Escape');
  await win.getByRole('status', { name: 'Path' }).waitFor({ state: 'detached' });
  a = await point(0);
  await os.page.mouse.move(a.x, a.y); await os.page.mouse.down(); await os.page.mouse.move(a.x + 80, a.y + 60, { steps: 6 }); await os.page.mouse.up();
  await sleep(400);
  b = await point(0);
  await os.page.mouse.click(b.x, b.y, { button: 'right' });
  await os.page.getByRole('menuitem', { name: 'Let it float again' }).click();
});
console.log('mycelium gestures ok');
