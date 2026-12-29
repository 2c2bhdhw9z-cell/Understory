/** Clicks through every Cards feature. Screenshots: tests/shots/cards-*.png */
import { readFileSync } from 'node:fs';
import { withOS, until, expectText, assert, sleep } from '../harness.mjs';
import { answer, fresh, nextLabel, parseCSV, toCSV, cardsFromCSV, DAY } from '../../public/apps/cards/model.js';

const step = (name) => { if (process.env.STEPS) console.log('-', name); };

// The scheduler and the CSV reader, on their own.
const now = new Date(2026, 5, 10, 12).getTime();
assert.deepEqual([1, 2, 3, 4].map((r) => nextLabel(fresh(), r, now)), ['1m', '6m', '10m', '4d']);
let s = answer(answer(fresh(), 3, now), 3, now + 600_000);
assert.equal(s.state, 'review');
assert.equal(s.interval, 1);
s = answer(s, 3, s.due);
assert.equal(s.interval, 3, '1 day at ease 2.5');
s = answer(s, 3, s.due);
assert.equal(s.interval, 8);
const [again, hard, good, easy] = [1, 2, 3, 4].map((r) => answer(s, r, s.due));
assert.ok(again.state === 'relearning' && again.ease < s.ease && again.lapses === 1);
assert.ok(hard.interval > s.interval && good.interval > hard.interval && easy.interval > good.interval);
assert.equal(answer(again, 3, again.due).interval, 1);
assert.ok(answer(s, 3, s.due + 10 * DAY).interval > good.interval, 'recalling late earns a longer wait');
assert.deepEqual(parseCSV('a;b\n"x;1";"say ""hi"""\n'), [['a', 'b'], ['x;1', 'say "hi"']]);
const tricky = [{ front: 'a, b', back: 'line1\nline2', reverse: true }, { front: '"q"', back: ' padded ', reverse: false }];
assert.deepEqual(parseCSV(toCSV(tricky)).slice(1), [['a, b', 'line1\nline2', 'yes'], ['"q"', ' padded ', 'no']]);
assert.equal(cardsFromCSV('front,back\nonly\nx,y').skipped, 1);

await withOS(async (os) => {
  const { page } = os;
  await os.register('ada');
  await os.api('PATCH', '/api/settings', { garden: false });
  const list = async (c) => (await os.api('GET', `/api/db/${c}`)).data;
  const card = async (front) => (await list('flashcards')).find((c) => c.front === front);
  let win = await os.open('cards');
  const button = (name) => win.getByRole('button', { name, exact: true });
  const deck = (name) => win.locator('.cards-deck', { hasText: name });
  const face = () => win.locator('.cards-face');
  const rate = (name) => win.locator('.cards-rate', { hasText: name });

  step('two starter decks appear once');
  await expectText(deck('Forest trees'), '15 new');
  await expectText(deck('Spanish in the woods'), '20 new');
  await until(async () => (await list('flashcards')).length === 30, '30 starter cards');
  await os.shot('cards-home');

  step('study: show answer, visible intervals, ratings');
  await deck('Forest trees').getByRole('button', { name: 'Study' }).click();
  await expectText(face(), 'English oak');
  assert.doesNotMatch(await face().innerText(), /Quercus/);
  await page.keyboard.press('Space');
  await expectText(face(), 'Quercus robur');
  await expectText(rate('Again'), '1m');
  await expectText(rate('Hard'), '6m');
  await expectText(rate('Good'), '10m');
  await expectText(rate('Easy'), '4d');
  await os.shot('cards-study');
  await page.keyboard.press('3');
  await expectText(face(), 'European beech');
  await win.getByRole('button', { name: /Show answer/ }).click();
  await rate('Easy').click();
  await expectText(face(), 'Silver birch');
  assert.equal((await card('European beech')).s.interval, 4);
  assert.equal((await card('English oak')).s.state, 'learning');

  step('undo the last answer');
  await win.getByRole('button', { name: 'Undo' }).click();
  await expectText(face(), 'European beech');
  await until(async () => !(await card('European beech')).s && (await list('cardlog')).length === 1, 'undone');
  await page.keyboard.press('Space');
  await page.keyboard.press('4');
  await until(async () => (await card('European beech')).s?.interval === 4, 'answered again');
  await button('End').click();
  await expectText(deck('Forest trees'), '13 new');
  await expectText(deck('Forest trees'), '1 learning');

  step('a review that is due shows longer intervals');
  const rowan = await card('Rowan');
  await os.api('PATCH', `/api/db/flashcards/${rowan.id}`, { s: { state: 'review', interval: 8, ease: 2.5, reps: 4, lapses: 0, due: Date.now() - 1000 } });
  await page.reload();
  win = page.locator('.window[data-app="cards"]');
  await expectText(deck('Forest trees'), '1 due');
  await deck('Forest trees').getByRole('button', { name: 'Study' }).click();
  await expectText(face(), 'Rowan');
  await page.keyboard.press('Space');
  await expectText(rate('Good'), '20d');
  await expectText(rate('Again'), '10m');
  await rate('Good').click();
  await until(async () => (await card('Rowan')).s.interval === 20, 'scheduled');
  await button('End').click();

  step('new deck, fast card entry');
  await button('New deck').click();
  await page.locator('.modal').locator('input').fill('Knots');
  await page.keyboard.press('Enter');
  await expectText(win, 'This deck is empty');
  await os.type(win.getByLabel('Front'), 'Knot for a loop');
  await os.type(win.getByLabel('Back'), 'Bowline');
  await sleep(1500);
  await page.keyboard.type(' knot', { delay: 60 });
  await page.keyboard.press('Control+Enter');
  await until(async () => (await card('Knot for a loop'))?.back === 'Bowline knot', 'added');
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('aria-label')), 'Front');
  await page.keyboard.type('Two ropes', { delay: 30 });
  await win.getByLabel('Back').fill('Sheet bend');
  await win.getByLabel('Also study reversed').check();
  await button('Add card').click();
  await until(async () => (await card('Two ropes'))?.reverse === true, 'reversed card');

  step('edit, delete with undo, search');
  await button('Edit card Two ropes').click();
  await page.locator('.modal').getByLabel('Front', { exact: true }).fill('Joins two ropes');
  await page.locator('.modal').getByRole('button', { name: 'Save card' }).click();
  await until(async () => (await card('Joins two ropes'))?.back === 'Sheet bend', 'edited');
  await button('Delete card Joins two ropes').click();
  await until(async () => !(await card('Joins two ropes')), 'deleted');
  await page.locator('.toast').getByRole('button', { name: 'Undo' }).click();
  await until(async () => (await card('Joins two ropes'))?.reverse, 'restored');
  await win.getByRole('textbox', { name: 'Search this deck' }).fill('bowl');
  assert.equal(await win.locator('.cards-table tbody tr').count(), 1);
  await win.getByRole('textbox', { name: 'Search this deck' }).fill('');
  await os.shot('cards-deck');

  step('reversed cards are studied both ways');
  await button('Study').click();
  await expectText(win.locator('.cards-studyhead'), '3 new');
  const seen = [];
  for (let i = 0; i < 3; i++) {
    await face().waitFor();
    await until(async () => !(await face().innerText()).includes('Sheet bend\nJoins'), 'fresh face');
    seen.push((await win.locator('.cards-q').innerText()).trim());
    await page.keyboard.press('Space');
    await page.keyboard.press('4');
    await until(async () => (await list('cardlog')).length === 4 + i, 'logged');
  }
  assert.deepEqual(seen.sort(), ['Joins two ropes', 'Knot for a loop', 'Sheet bend']);
  await expectText(win, 'Done for now');
  await button('Back to decks').click();

  step('CSV export and import');
  await deck('Knots').getByRole('button', { name: 'Cards' }).click();
  await button('Deck').click();
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('menuitem', { name: 'Download CSV' }).click()]);
  assert.match(readFileSync(await dl.path(), 'utf8'), /front,back,reversed\r\nKnot for a loop,Bowline knot,no\r\nJoins two ropes,Sheet bend,yes/);
  await button('Decks').click();
  await button('Import CSV').click();
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('menuitem', { name: 'From this computer…' }).click()]);
  await chooser.setFiles({ name: 'Birds.csv', mimeType: 'text/csv', buffer: Buffer.from('front,back,reversed\n"Robin, European",Erithacus rubecula,no\nWren,"Troglodytes\ntroglodytes",yes\nlonely\n') });
  await expectText(page.locator('.modal'), 'Add 2 cards to a new deck “Birds”?');
  await expectText(page.locator('.modal'), '1 row has only one side');
  await page.locator('.modal').getByRole('button', { name: 'Import' }).click();
  await until(async () => (await card('Robin, European')) && (await card('Wren'))?.back === 'Troglodytes\ntroglodytes', 'imported');
  await expectText(win, 'Robin, European');

  step('import from Files into a deck');
  await page.evaluate(() => fetch('/api/fs/write?path=/Documents/more.csv', { method: 'PUT', headers: { 'X-Understory': '1' }, body: 'Dunnock\tPrunella modularis\n' }));
  await button('Deck').click();
  await page.getByRole('menuitem', { name: 'Import CSV into this deck…' }).click();
  await page.getByRole('menuitem', { name: 'From Files…' }).click();
  await page.locator('.modal').getByRole('button', { name: /more\.csv/ }).dblclick();
  await page.locator('.modal').getByRole('button', { name: 'Import' }).click();
  await until(async () => (await card('Dunnock'))?.deckId === (await card('Wren')).deckId, 'added to Birds');

  step('statistics and persistence');
  await button('Statistics').click();
  await expectText(win, 'answers today');
  await expectText(win.locator('.cards-tiles'), '100%');
  await os.shot('cards-stats');
  await os.restart();
  await page.reload();
  win = page.locator('.window[data-app="cards"]');
  await button('Decks').click();
  await expectText(deck('Birds'), '4 new');
  assert.equal(await win.locator('.cards-deck').count(), 4);

  step('delete a deck, then undo');
  await deck('Birds').getByRole('button', { name: 'Cards' }).click();
  await button('Deck').click();
  await page.getByRole('menuitem', { name: 'Delete deck' }).click();
  await page.locator('.modal').getByRole('button', { name: 'Delete' }).click();
  await until(async () => (await list('carddecks')).length === 3, 'deck gone');
  await page.locator('.toast').getByRole('button', { name: 'Undo' }).click();
  await until(async () => (await list('carddecks')).length === 4 && (await card('Dunnock')), 'deck back');

  step('narrow and light');
  await os.api('PATCH', '/api/settings', { theme: 'light' });
  await page.reload();
  win = page.locator('.window[data-app="cards"]');
  await win.evaluate((w) => { w.style.width = '460px'; w.style.height = '600px'; });
  await button('Decks').click();
  await os.shot('cards-light-narrow');
  await deck('Spanish').getByRole('button', { name: 'Study' }).click();
  await expectText(face(), 'the tree');
  await page.keyboard.press('Space');
  await expectText(face(), 'el árbol');
  await sleep(400);
  await os.shot('cards-light-study');
});
console.log('cards ok');
