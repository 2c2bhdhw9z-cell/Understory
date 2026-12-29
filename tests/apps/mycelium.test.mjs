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
  await win.getByLabel('First item').click();
  await win.getByRole('option', { name: /Fern care/ }).click();
  await win.getByLabel('Second item').click();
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
  await os.page.getByLabel('First item').fill('potting');
  await os.page.getByRole('option', { name: /Buy potting soil/ }).click();
  await os.page.getByLabel('Second item').fill('spore');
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
