/** Rootbound: the rules on their own, then whole games won and lost by clicking. Screenshots: tests/shots/rootbound-*.png */
import { withOS, until, expectText, assert, sleep } from '../harness.mjs';
import { newGame, play, replay, legal, soil, SEEDS, W, N, WATER, STONE, CLAY, neighbours } from '../../public/apps/rootbound/engine.js';
import { chooseTurn } from '../../public/apps/rootbound/ai.js';

const step = (name) => { if (process.env.STEPS) console.log('-', name); };

// The soil is mirrored and the pockets are reachable.
for (let seed = 1; seed <= 60; seed++) {
  const { terrain, drops } = soil(seed);
  terrain.forEach((t, i) => { const m = i - (i % W) + (W - 1 - (i % W)); assert.equal(terrain[m], t); assert.equal(drops[m], drops[i]); });
}
// Turn one has a single growth; drinking, double grip, clay, stone and winning.
let g = newGame(7);
assert.equal(g.growth, 1);
assert.equal(play(g, SEEDS[1] + W), null, 'cannot grow from the other side');
g = play(g, SEEDS[0] + W);
assert.equal(g.turn, 1);
assert.equal(g.growth, 2);
const rig = newGame(7);
rig.terrain.fill(0); rig.drops.fill(0);
rig.terrain[11] = WATER; rig.drops[11] = 9; // beside (2,1)
rig.terrain[SEEDS[0] + W] = CLAY;
rig.total = 9;
assert.equal(legal(rig).includes(SEEDS[0] + W), false, 'clay needs 2 growth');
let after = play(rig, 2);
assert.deepEqual(after.score, [1, 0], 'one square beside a pocket drinks 1');
after = play(after, -1);
after = play(after, SEEDS[0] + W);
assert.deepEqual(after.score, [3, 0], 'two squares beside it drink 2');
for (let i = 0; i < 4 && !after.over; i++) after = play(after, -1);
assert.equal(after.over?.winner, 0, 'more than half wins');
assert.equal(play(after, -1), null);
// The levels are in order of strength.
const match = (a, b, seed) => {
  let s = newGame(seed);
  let n = seed;
  const rand = () => ((n = (n * 16807) % 2147483647) / 2147483647);
  while (!s.over) for (const x of chooseTurn(s, s.turn ? b : a, rand)) s = play(s, x);
  return s.over.winner;
};
const wins = (a, b) => [11, 12, 13, 14, 15, 16].filter((seed) => match(a, b, seed) === 1).length;
assert.ok(wins('sprout', 'sapling') >= 4, 'sapling beats sprout');
assert.ok(wins('sapling', 'oldgrowth') >= 3, 'old growth beats sapling');

await withOS(async (os) => {
  const { page } = os;
  await os.register('ada');
  await os.api('PATCH', '/api/settings', { garden: false });
  let win = await os.open('rootbound');
  const button = (name) => win.getByRole('button', { name, exact: true });
  const cell = (i) => win.locator(`[data-cell="${i}"]`);
  const over = () => win.locator('.rootbound-over');
  const say = () => win.locator('.rootbound-say');
  const prefs = async () => (await os.api('GET', '/api/prefs/rootbound')).data;
  const state = async () => { const { game } = await prefs(); return replay(game.seed, game.actions).state; };
  const myTurn = () => until(async () => (await over().count()) > 0 || (await button('End turn').isEnabled()), 'my turn', 20_000);
  const board = () => win.locator('.rootbound-hit').evaluateAll((all) => all.map((r) => r.getAttribute('aria-label')).join('|'));

  step('a fresh game, saved at once');
  await until(async () => (await prefs()).game, 'game saved');
  await os.shot('rootbound-start');
  await expectText(say(), '1 growth');

  step('a square far from your roots is refused with a reason');
  const far = (await state()).terrain.findIndex((t, i) => i > N - W && t !== STONE && t !== WATER);
  await cell(far).click();
  await expectText(say(), 'Roots only grow from your own roots');

  step('keyboard: Enter grows under the seedling, the computer replies, U takes it back');
  for (const key of ['ArrowUp', 'ArrowLeft']) for (let i = 0; i < 9; i++) await page.keyboard.press(key);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  await until(async () => (await state()).own[SEEDS[0] + W] === 1, 'grown');
  await myTurn();
  await expectText(win.locator('.rootbound-log'), 'Computer grew');
  await page.keyboard.press('u');
  await until(async () => (await state()).own[SEEDS[0] + W] === 0 && (await state()).round === 1, 'undone');
  await button('Undo (U)').isDisabled();

  step('hint numbers the squares to take');
  await button('Hint (H)').click();
  await win.locator('.rootbound-hintmark').first().waitFor();

  step('changing level asks first, then plays a whole game by clicking');
  await cell(SEEDS[0] + W).click();
  await myTurn();
  await win.getByRole('tab', { name: 'Sprout' }).click();
  await page.locator('.modal').getByRole('button', { name: 'New game' }).click();
  await until(async () => (await prefs()).game.level === 'sprout' && (await prefs()).game.actions.length === 0, 'sprout game');
  let reloaded = false;
  for (let turn = 0; turn < 40; turn++) {
    await myTurn();
    if (await over().count()) break;
    await sleep(320);
    for (const a of chooseTurn(await state(), 'oldgrowth', () => 0.5)) {
      if (a >= 0) await cell(a).click();
      else await button('End turn').click();
    }
    if (turn === 3 && !reloaded) {
      await myTurn();
      await sleep(400);
      const before = await board();
      await page.reload();
      win = page.locator('.window[data-app="rootbound"]');
      await win.locator('.rootbound-board').waitFor();
      assert.equal(await board(), before, 'the game survives a reload');
      reloaded = true;
      await os.shot('rootbound-mid');
    }
  }
  await over().waitFor();
  await until(async () => (await state()).over, 'final position saved');
  const end = await state();
  assert.ok(end.over, 'the game ended');
  await expectText(over(), end.over.winner === 0 ? 'You win!' : end.over.winner === 1 ? 'The computer wins' : 'A draw');
  await expectText(over(), `${end.score[0]} to ${end.score[1]}`);
  // Sprout wanders at random and now and then comes out ahead, so the statistics expect whatever happened.
  const won = end.over.winner === 0 ? 1 : 0;
  await until(async () => (await prefs()).stats?.sprout?.played === 1, 'result counted');
  assert.equal(await button('Undo (U)').isDisabled(), true);
  await os.shot('rootbound-won');
  await button('See the board').click();
  await over().waitFor({ state: 'detached' });
  await button('Show result').click();
  const map = (await prefs()).game.seed;
  await button('Same patch').click();
  await until(async () => (await prefs()).game.actions.length === 0 && (await prefs()).game.seed === map, 'rematch on the same map');
  await expectText(win.locator('.rootbound-score.you'), '+0 a turn');

  step('losing: only ever ending the turn against Old growth');
  await win.getByRole('tab', { name: 'Old growth' }).click();
  await until(async () => (await prefs()).game.level === 'oldgrowth', 'old growth game');
  for (let turn = 0; turn < 40; turn++) {
    await myTurn();
    if (await over().count()) break;
    await button('End turn').click();
  }
  await expectText(over(), 'The computer wins');
  await until(async () => (await prefs()).stats?.oldgrowth?.lost === 1, 'loss counted');

  step('statistics survive a reload and can be reset');
  await page.reload();
  win = page.locator('.window[data-app="rootbound"]');
  await over().waitFor();
  await button('Statistics').first().click();
  const modal = page.locator('.modal');
  await expectText(modal.locator('tr[data-level="sprout"]'), new RegExp(`Sprout\\s+1\\s+${won}\\s+${end.over.winner === 1 ? 1 : 0}\\s+${end.over.winner === -1 ? 1 : 0}\\s+${won}\\s+${won}`));
  await expectText(modal.locator('tr[data-level="oldgrowth"]'), /Old growth\s+1\s+0\s+1/);
  await os.shot('rootbound-stats');
  await modal.getByRole('button', { name: 'Close' }).click();

  step('reset statistics, help, mute');
  await button('Statistics').first().click();
  await modal.getByRole('button', { name: 'Reset statistics' }).click();
  await page.locator('.modal').last().getByRole('button', { name: 'Reset', exact: true }).click();
  await until(async () => !Object.keys((await prefs()).stats || {}).length, 'statistics reset');
  await page.locator('.modal').waitFor({ state: 'detached' });
  await button('How to play').click();
  await expectText(page.locator('.modal'), 'more than half of all the water');
  await page.keyboard.press('Escape');
  await page.locator('.modal').waitFor({ state: 'detached' });
  await button('Turn sounds off').click();
  await until(async () => (await prefs()).muted === true, 'muted');
  await button('Turn sounds on').click();

  step('keys N, Space and E; a closed window comes back to the same game');
  await button('New game').click();
  await myTurn();
  await page.keyboard.press('ArrowLeft'); // focus is back on the game after the dialog-free new game
  for (const key of ['ArrowUp', 'ArrowLeft']) for (let i = 0; i < 9; i++) await page.keyboard.press(key);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Space');
  await until(async () => (await state()).own[SEEDS[0] + W] === 1, 'grown with Space');
  await myTurn();
  await page.keyboard.press('e');
  await myTurn();
  await until(async () => (await state()).round === 3, 'turn ended with E');
  await page.keyboard.press('n');
  await page.locator('.modal').getByRole('button', { name: 'Cancel' }).click();
  await page.locator('.modal').waitFor({ state: 'detached' });
  assert.equal((await state()).round, 3, 'cancel keeps the game');
  await sleep(400);
  const kept = await board();
  await page.locator('.window[data-app="rootbound"] .titlebar').getByRole('button', { name: /close/i }).click();
  await page.locator('.window[data-app="rootbound"]').waitFor({ state: 'detached' });
  win = await os.open('rootbound');
  assert.equal(await board(), kept, 'reopened on the same game');
  await until(() => page.evaluate(() => document.activeElement.classList.contains('rootbound')), 'the game has the keyboard');
  await page.keyboard.press('n');
  await page.locator('.modal').getByRole('button', { name: 'New game' }).click();
  await until(async () => (await prefs()).game.actions.length === 0, 'fresh game by key');
  await page.locator('.modal').waitFor({ state: 'detached' });
  await page.keyboard.press('e');
  await until(async () => (await state()).round === 2, 'keys still work after the dialog');

  step('light theme, narrow window');
  await os.api('PATCH', '/api/settings', { theme: 'light' });
  await button('New game').click();
  await page.locator('.modal').getByRole('button', { name: 'New game' }).click();
  await page.locator('.modal').waitFor({ state: 'detached' });
  await page.evaluate(() => { const el = document.querySelector('.window[data-app="rootbound"]'); el.style.width = '440px'; el.style.height = '600px'; });
  await myTurn();
  await cell(SEEDS[0] + W).click();
  await myTurn();
  await sleep(400);
  await os.shot('rootbound-narrow-light');
});
console.log('rootbound: all checks passed');
