/** Fireflies: every level proved solvable, then played by clicking. Screenshots: tests/shots/fireflies-*.png */
import { withOS, until, expectText, assert, sleep } from '../harness.mjs';
import { parse, flash, solve, solved, problem, generate, hash, readGarden } from '../../public/apps/fireflies/engine.js';
import { LEVELS } from '../../public/apps/fireflies/levels.js';

const step = (name) => { if (process.env.STEPS) console.log('-', name); };

// Every level is solvable and its par is the true minimum.
const answers = LEVELS.map((level, i) => {
  assert.equal(problem(level), null, `level ${i + 1} is well formed`);
  const answer = solve(level, { maxDepth: 12, maxStates: 600_000 });
  assert.ok(answer, `level ${i + 1} has a solution`);
  assert.equal(answer.moves.length, level.par, `level ${i + 1} par`);
  return answer.moves;
});
assert.equal(LEVELS.length, 20);
// The rules: a lone firefly lands on the lantern, two stop one square short, moss catches.
const rule = (rows, at) => flash(parse({ w: 5, h: 1, rows }), parse({ w: 5, h: 1, rows }).flies.map((f) => f.at), at);
assert.deepEqual(rule(['a....'], 4).next, [4]);
assert.deepEqual(rule(['a...a'], 2).next, [1, 3]);
assert.deepEqual(rule(['a.m..'], 4).next, [2]);
assert.equal(rule(['a.T..'], 4).moved, 0);
assert.equal(rule(['a.~..'], 2), null, 'no lantern over water');
// The daily puzzle is the same for everyone on a date, and can be solved.
const spec = { w: 6, h: 6, trees: 4, ponds: 2, moss: 1, a: 2, b: 1, minPar: 5, maxPar: 7 };
const daily = generate(hash('2026-12-29#0'), spec);
assert.deepEqual(daily, generate(hash('2026-12-29#0'), spec));
assert.equal(solve(daily).moves.length, daily.par);

// Shared files are checked before anything is trusted.
assert.equal(readGarden(JSON.stringify({ name: 'x', w: 5, h: 5, rows: ['a....', '.....', '..A..', '.....', '.....'], par: 99 })).par, 2);
for (const bad of ['nope', '{}', '{"w":9,"h":9,"rows":[]}', JSON.stringify({ w: 5, h: 5, rows: ['a....', '.....', '.....', '.....', '.....'] })]) assert.throws(() => readGarden(bad));

await withOS(async (os) => {
  const { page } = os;
  await os.register('ada');
  await os.api('PATCH', '/api/settings', { garden: false });
  let win = await os.open('fireflies');
  const cell = (i) => win.locator(`[data-cell="${i}"]`);
  const button = (name) => win.getByRole('button', { name, exact: true });
  const moves = () => win.locator('.fireflies-moves');
  const prefs = async () => (await os.api('GET', '/api/prefs/fireflies')).data;

  step('the chooser lists all levels');
  assert.equal(await win.locator('.fireflies-tile').count(), 20);
  await sleep(500);
  await os.shot('fireflies-home');

  step('finish levels by clicking');
  await button('Start').click();
  for (let i = 0; i < 6; i++) {
    await expectText(win.locator('.fireflies-name'), `${i + 1} · ${LEVELS[i].name}`);
    for (const at of answers[i]) await cell(at).click();
    await expectText(win.locator('.fireflies-win'), `Solved with ${LEVELS[i].par} lantern`);
    await win.locator('.fireflies-bigstars [data-stars="3"]').waitFor();
    await button('Next puzzle').click();
  }
  await until(async () => Object.keys((await prefs()).progress || {}).length === 6, 'progress saved');

  step('move counter, undo, restart, reload keeps the board');
  await expectText(moves(), 'Lanterns 0');
  const seventh = answers[6];
  await cell(seventh[0]).click();
  await cell(seventh[1]).click();
  await expectText(moves(), 'Lanterns 2');
  await button('Undo (U)').click();
  await expectText(moves(), 'Lanterns 1');
  await cell(seventh[1]).click();
  await until(async () => (await prefs()).boards?.c7?.moves.length === 2, 'board saved');
  await page.reload();
  win = page.locator('.window[data-app="fireflies"]');
  await win.locator('.fireflies-board').waitFor();
  await expectText(moves(), 'Lanterns 2');
  await button('Restart (R)').click();
  await expectText(moves(), 'Lanterns 0');

  step('hint points at a cell that leads home; a hint costs a star');
  await button('Hint (H)').click();
  await win.locator('.fireflies-cell.hint').waitFor();
  for (let n = 0; n < LEVELS[6].par; n++) {
    await button('Hint (H)').click();
    await win.locator('.fireflies-cell.hint').waitFor();
    await win.locator('.fireflies-cell.hint').click();
    await sleep(60);
  }
  await win.locator('.fireflies-bigstars [data-stars="2"]').waitFor();
  await os.shot('fireflies-solved');

  step('keyboard play');
  await button('All puzzles').click();
  await win.locator('.fireflies-tile', { hasText: 'First light' }).click();
  await button('Play again').click();
  // Level 1: the lantern goes on the bloom, row 3 column 5.
  for (const key of ['ArrowDown', 'ArrowDown', 'ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowRight']) await page.keyboard.press(key);
  await page.keyboard.press('Enter');
  await win.locator('.fireflies-win').waitFor();
  await page.keyboard.press('u');
  await win.locator('.fireflies-win').waitFor({ state: 'detached' });
  await page.keyboard.press('Space');
  await win.locator('.fireflies-win').waitFor();
  await page.keyboard.press('n');
  await expectText(win.locator('.fireflies-name'), '2 ·');

  step('a harder level with two colours, played out');
  await button('Puzzles').click();
  await win.locator('.fireflies-tile', { hasText: 'Marsh lights' }).click();
  await os.shot('fireflies-level');
  for (const at of answers[17]) { await cell(at).click(); await sleep(50); }
  await expectText(win.locator('.fireflies-win'), 'Solved with 7 lanterns');

  step("today's puzzle");
  await button('All puzzles').click();
  await win.getByRole('button', { name: /Today's puzzle/ }).click();
  await win.locator('.fireflies-board').waitFor();
  const day = await page.evaluate(async () => (await import('@os/ui')).fmt.iso());
  let level = null;
  for (let n = 0; !level; n++) level = generate(hash(`${day}#${n}`), spec);
  for (const at of solve(level).moves) { await cell(at).click(); await sleep(50); }
  await win.locator('.fireflies-win').waitFor();
  await button('All puzzles').click();
  await expectText(win.locator('.fireflies-streak'), 'Daily streak: 1 day');
  step('an earlier day can be played, without counting towards the streak');
  await win.getByRole('group', { name: 'Earlier daily puzzles' }).getByRole('button').first().click();
  await expectText(win.locator('.fireflies-name'), 'Daily puzzle ·');
  const past = await win.locator('.fireflies-name').innerText().then((t) => t.split('· ')[1].trim());
  let old = null;
  for (let n = 0; !old; n++) old = generate(hash(`${past}#${n}`), spec);
  for (const at of solve(old).moves) { await cell(at).click(); await sleep(50); }
  await win.locator('.fireflies-win').waitFor();
  await button('All puzzles').click();
  await expectText(win.locator('.fireflies-streak'), 'Daily streak: 1 day');

  step('workshop: paint, check, save and play');
  await button('Workshop').click();
  await win.getByRole('button', { name: 'Check' }).click();
  await expectText(win.locator('.fireflies-result'), 'Add at least one firefly');
  const paint = (r, c) => win.getByRole('button', { name: new RegExp(`^Row ${r}, column ${c}:`) }).click();
  await paint(1, 1);
  await win.getByRole('button', { name: 'Amber bloom' }).click();
  await paint(3, 3);
  await win.getByRole('button', { name: 'Check' }).click();
  await expectText(win.locator('.fireflies-result'), 'Solvable in 2 lanterns');
  await sleep(200);
  await os.shot('fireflies-workshop');
  await win.getByRole('button', { name: 'Save and play' }).click();
  await page.getByLabel('Name this garden').fill('Test patch');
  await page.locator('.modal').getByRole('button', { name: 'Save', exact: true }).click();
  await expectText(win.locator('.fireflies-name'), 'Test patch');
  await cell(2).click();
  await cell(12).click();
  await expectText(win.locator('.fireflies-win'), 'Solved with 2 lanterns');
  await until(async () => (await prefs()).gardens?.[0]?.name === 'Test patch', 'garden saved');

  step('share a garden as a file, delete it, and open the file again');
  await button('All puzzles').click();
  await button('Workshop').click();
  await win.getByRole('button', { name: 'To Files' }).click();
  await page.locator('.modal').getByRole('button', { name: 'Save', exact: true }).click();
  const file = '/Documents/Test patch.fireflies';
  await until(async () => (await os.api('GET', `/api/fs/stat?path=${encodeURIComponent(file)}`)).status === 200, 'file written');
  await win.getByRole('button', { name: 'Delete Test patch' }).click();
  await page.locator('.modal').getByRole('button', { name: 'Delete' }).click();
  await until(async () => (await prefs()).gardens?.length === 0, 'deleted');
  win = await os.open('fireflies', { path: file });
  await expectText(win.locator('.fireflies-name'), 'Test patch');
  await expectText(win.locator('.fireflies-par'), 'Best possible 2');
  await button('Puzzles').click();
  await button('Workshop').click();
  await button('Open file…').click();
  await page.locator('.modal').getByRole('button', { name: 'Test patch.fireflies' }).click();
  await page.locator('.modal').getByRole('button', { name: 'Open', exact: true }).click();
  await expectText(win.locator('.fireflies-name'), 'Test patch');
  assert.equal((await prefs()).gardens.length, 1, 'no second copy');

  step('saved gardens: edit, save, play, delete; painting by keyboard');
  await button('Puzzles').click();
  await button('Workshop').click();
  await win.getByRole('button', { name: 'Edit' }).click();
  await win.getByRole('tab', { name: '6×6' }).click();
  assert.equal(await win.locator('.fireflies-paint button').count(), 36);
  await win.getByRole('button', { name: /^Row 1, column 1:/ }).focus();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('6');
  await page.keyboard.press('Enter');
  await win.getByRole('button', { name: 'Row 2, column 2: tree' }).waitFor();
  await win.getByRole('button', { name: 'Save', exact: true }).click();
  await page.getByLabel('Name this garden').fill('Wider patch');
  await page.locator('.modal').getByRole('button', { name: 'Save', exact: true }).click();
  await until(async () => (await prefs()).gardens?.length === 2, 'two gardens');
  await win.locator('.fireflies-garden', { hasText: 'Wider patch' }).getByRole('button', { name: 'Play' }).click();
  await expectText(win.locator('.fireflies-name'), 'Wider patch');
  await button('Puzzles').click();
  await button('Workshop').click();
  await win.locator('.fireflies-garden', { hasText: 'Wider patch' }).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await page.locator('.modal').getByRole('button', { name: 'Delete' }).click();
  await until(async () => (await prefs()).gardens?.length === 1, 'deleted');
  await button('Clear').click();
  await win.getByRole('button', { name: 'Check' }).click();
  await expectText(win.locator('.fireflies-result'), 'Add at least one firefly');
  await button('Puzzles').click();

  step('help, mute, preview, and the window remembers its puzzle');
  await win.getByRole('button', { name: 'How to play' }).click();
  await expectText(page.locator('.modal'), 'get every firefly to rest on a bloom');
  await page.keyboard.press('Escape');
  await page.locator('.modal').waitFor({ state: 'detached' });
  await win.locator('.fireflies-tile', { hasText: 'Crossed paths' }).click();
  await win.getByRole('button', { name: 'Restart (R)' }).click();
  await win.getByRole('button', { name: 'Turn sounds off' }).click();
  await until(async () => (await prefs()).muted === true, 'muted');
  await win.getByRole('button', { name: 'Turn sounds on' }).click();
  await cell(answers[5][0]).hover();
  await win.locator('.fireflies-preview').first().waitFor();
  await os.shot('fireflies-preview');
  await win.getByRole('button', { name: 'How to play' }).click();
  await page.locator('.modal').getByRole('button', { name: 'Got it' }).click();
  await page.locator('.window[data-app="fireflies"] .titlebar').getByRole('button', { name: /close/i }).click();
  await page.locator('.window[data-app="fireflies"]').waitFor({ state: 'detached' });
  win = await os.open('fireflies');
  await expectText(win.locator('.fireflies-name'), 'Crossed paths');
  await button('Puzzles').click();

  step('light theme and a narrow window');
  await os.api('PATCH', '/api/settings', { theme: 'light' });
  await win.locator('.fireflies-tile', { hasText: 'Longest night' }).click();
  await page.evaluate(async () => { const el = document.querySelector('.window[data-app="fireflies"]'); el.style.width = '440px'; el.style.height = '520px'; });
  await sleep(300);
  await os.shot('fireflies-narrow-light');
});
console.log('fireflies: all checks passed');
