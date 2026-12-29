// The demo world: "Explore with the demo account" gives a linked, lived-in account, and nobody else gets any of it.
import { withOS, assert, until, sleep } from '../harness.mjs';

await withOS(async (os) => {
  const { page } = os;
  const get = async (url) => {
    const res = await os.api('GET', url);
    assert.equal(res.status, 200, url);
    return res.data;
  };
  const explore = async () => {
    await page.getByRole('button', { name: 'Explore with the demo account' }).click();
    await page.locator('.dock').waitFor();
    await os.skipTour();
  };

  // Someone else is here first.
  await os.register('ada');
  await os.logout();
  await explore();

  const collections = { notes: 14, tasks: 20, tasklists: 5, events: 16, contacts: 10, habits: 5, journal: 16, transactions: 20, budgets: 5, ledger_rules: 1, carddecks: 2, flashcards: 18, boards: 1, playlists: 1, alarms: 2, timers: 2, readerbooks: 1 };
  const docs = {};
  for (const [name, count] of Object.entries(collections)) {
    docs[name] = await get(`/api/db/${name}`);
    assert.equal(docs[name].length, count, name);
  }

  // Every [[wiki link]] has a note to go to, and every picture or file a document points at is there.
  const titles = new Set(docs.notes.map((n) => n.title));
  const files = await get('/api/fs/all');
  const paths = new Set(files.map((f) => f.path));
  for (const note of docs.notes) {
    for (const [, title] of note.body.matchAll(/\[\[([^\]|]+)/g)) assert.ok(titles.has(title), `${note.title} links to a missing note: ${title}`);
    for (const [, path] of note.body.matchAll(/\]\((\/[^)]+)\)/g)) assert.ok(paths.has(path), `${note.title} shows a missing file: ${path}`);
  }
  const deck = await get('/api/fs/raw?path=/Documents/Village-hall-talk.deck');
  assert.equal(deck.slides.length, 8);
  for (const slide of deck.slides) if (slide.image) assert.ok(paths.has(slide.image), `slide picture ${slide.image}`);
  for (const track of docs.playlists[0].tracks) assert.ok(files.some((f) => f.id === track && f.mime === 'audio/wav'), 'playlist track');

  // Roots: every seeded link still has both ends.
  const graph = await get('/api/links');
  assert.equal(graph.links.length, 48);

  // Dates follow today.
  const today = await page.evaluate(() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; });
  assert.ok(docs.tasks.filter((x) => !x.done && x.due === today).length >= 3, 'tasks due today');
  assert.ok(docs.tasks.some((x) => !x.done && x.due && x.due < today), 'an overdue task');
  assert.ok(docs.events.some((x) => x.date === today), 'an event today');
  assert.ok(docs.habits.some((h) => h.days[today]), 'a habit ticked today');
  assert.ok(docs.journal.some((j) => j.date === today), 'a journal entry today');
  const activity = await get('/api/activity');
  assert.ok(new Set(activity.map((a) => new Date(a.at).toDateString())).size > 20, 'history spread over weeks');

  // Every installed app opens on the demo's things without a console error (the harness fails on those).
  const shows = {
    notes: 'Willow Brook Wood', tasks: 'Heel in the bare-root trees', calendar: 'Lunch with June', contacts: 'June Calloway', habits: 'Walk the wood', journal: /Frost until ten/,
    ledger: 'Guards and fencing', cards: 'Winter tree ID', sheets: 'Planting-plan.sheet', writer: 'Grant-application', slides: 'Village-hall-talk', music: 'Brook-lullaby',
    gallery: 'Grandmother-oak.png', board: 'Winter plan', mycelium: /linked items/, rings: /day streak/, files: 'Documents', code: 'planner.js', reader: 'Caring-for-young-trees',
    mail: 'Your demo wood is ready to explore', chat: /Two tawny owls/, clock: /Read the brook gauge/, calculator: /1\.203125/, fireflies: /4 of 20 solved/, studio: '/Music/Willow-Brook.song', sketch: /960 × 600/,
  };
  for (const { id } of await get('/api/apps')) {
    const win = await os.open(id);
    const want = shows[id];
    // innerText is what a person can read: hidden menus and closed drawers do not count.
    if (want) await until(async () => { const text = await win.innerText(); return typeof want === 'string' ? text.includes(want) : want.test(text); }, `${id} to show ${want}`);
    await sleep(250);
    await win.locator('[data-act="close"]').first().click();
    await win.waitFor({ state: 'detached' });
  }

  // Coming back signs in to the same account without a second helping.
  await os.logout();
  await explore();
  for (const [name, count] of Object.entries(collections)) assert.equal((await get(`/api/db/${name}`)).length, count, `${name} after signing in again`);
  assert.equal((await get('/api/links')).links.length, 48);

  // The other account got nothing: only the folders, welcome letter and notice every account starts with.
  await os.logout();
  await os.login('ada');
  for (const name of Object.keys(collections)) assert.deepEqual(await get(`/api/db/${name}`), [], `ada's ${name}`);
  assert.equal((await get('/api/fs/all')).length, 5);
  assert.equal((await get('/api/mail')).length, 1);
  assert.deepEqual((await get('/api/links')).links, []);
  assert.deepEqual(await get('/api/reminders'), []);
  assert.equal((await get('/api/notifications')).length, 1);
  assert.equal((await get('/api/chat')).rooms.reduce((n, r) => n + r.unread, 0), 0, 'nothing unread in chat');
});
console.log('demo: ok');
