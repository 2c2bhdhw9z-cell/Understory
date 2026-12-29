import { withOS, expectText, assert, until, sleep } from '../harness.mjs';
import { evaluate, format } from '../../public/apps/calculator/engine.js';
import { evaluateInt, showInt } from '../../public/apps/calculator/bits.js';
import { convert } from '../../public/apps/calculator/units.js';
import { between, addTo } from '../../public/apps/calculator/datemath.js';
import { keyPoints, zeros } from '../../public/apps/calculator/analyze.js';

// ---- the arithmetic on its own ----
const calc = (s, deg = true) => format(evaluate(s, { deg }));
for (const [input, expected] of [
  ['0.1+0.2', '0.3'], ['2+3*4', '14'], ['(2+3)*4', '20'], ['2^3^2', '512'], ['-2^2', '-4'], ['2^-1', '0.5'],
  ['200+10%', '220'], ['200-10%', '180'], ['200*10%', '20'], ['50%', '0.5'], ['5!', '120'], ['sqrt(16)+√9', '7'],
  ['sin(30)', '0.5'], ['cos(90)', '0'], ['asin(0.5)', '30'], ['ln(e)', '1'], ['log(1000)', '3'], ['log10(100)', '2'],
  ['2pi', '6.28318530718'], ['3(4+1)', '15'], ['1.2e+3+1', '1201'], ['10 mod 3', '1'], ['(2+3', '5'], ['4²×2', '32'],
]) assert.equal(calc(input), expected, input);
assert.equal(calc('sin(pi/2)', false), '1');
for (const bad of ['1/0', 'sqrt(-1)', '2 3', 'tan(90)', 'alert(1)', 'constructor', '2+', '(-3)!', 'ln(0)', ')'.repeat(3)]) assert.throws(() => calc(bad), bad);
assert.equal(showInt(evaluateInt('FF AND 0F', { base: 16 }), 16), 'F');
assert.equal(showInt(evaluateInt('1<<4 OR 1', { base: 10 }), 2), '10001');
assert.equal(showInt(evaluateInt('0-1', { base: 10, word: 8 }), 10, { word: 8 }), '-1');
assert.equal(showInt(evaluateInt('NOT 0', { base: 10, word: 8 }), 10, { word: 8, signed: false }), '255');
assert.equal(showInt(evaluateInt('200+100', { base: 10, word: 8, signed: false }), 10, { word: 8, signed: false }), '44');
assert.equal(convert('temperature', 100, 'C', 'F'), 212);
assert.equal(format(convert('length', 1, 'km', 'mi')), '0.621371192237');
assert.equal(format(convert('data', 1, 'KiB', 'B')), '1024');
assert.equal(between('2026-01-01', '2026-03-01').days, 59);
assert.equal(between('2026-01-31', '2026-03-01').months, 1);
assert.equal(addTo('2028-01-31', { months: 1 }), '2028-02-29');
assert.equal(addTo('2026-03-01', { days: 1 }, -1), '2026-02-28');
assert.equal(addTo('2026-02-30', { days: 1 }), null);
assert.deepEqual(zeros((x) => x * x - 4, -10, 10).map((x) => Math.round(x * 1e6) / 1e6), [-2, 2]);
assert.equal(zeros((x) => 1 / x, -1.0001, 1).length, 0);
const found = keyPoints([{ name: 'y1', fn: (x) => (x - 1) ** 2 }, { name: 'y2', fn: (x) => x + 1 }], -10, 10);
assert.deepEqual(found.map((p) => [p.kind, Math.round(p.x * 1000) / 1000]), [['zero', -1], ['crossing', 0], ['zero', 1], ['minimum', 1], ['crossing', 3]]);

await withOS(async (os) => {
  const { page } = os;
  await os.register('ada');
  let win = await os.open('calculator');
  const input = win.getByLabel('Expression');
  const key = (name) => win.getByRole('button', { name, exact: true }).click();

  // The field is ready to type in as soon as the app opens.
  await sleep(150);
  await page.keyboard.type('1,234+1');
  await expectText(win.locator('.calc-preview'), '= 1,235');
  await win.getByRole('button', { name: 'Copy result' }).click();
  await key('Clear');

  // Typing with the keyboard, live preview, Enter.
  await os.type(input, '2+3*4', 30);
  await expectText(win.locator('.calc-preview'), '= 14');
  await input.press('Enter');
  assert.equal(await input.inputValue(), '14');
  // After a result an operator carries on and a digit starts again.
  await input.press('+');
  await input.press('1');
  await input.press('Enter');
  assert.equal(await input.inputValue(), '15');
  await input.press('7');
  assert.equal(await input.inputValue(), '7');

  // Real clicks on the keypad.
  await key('Clear');
  for (const k of ['7', 'Multiply', '8', 'Equals']) await key(k);
  assert.equal(await input.inputValue(), '56');
  await key('Square root');
  assert.equal(await input.inputValue(), 'sqrt(56)');
  await key('Clear');
  for (const k of ['2', '0', '0', 'Plus', '1', '0', 'Percent', 'Equals']) await key(k);
  assert.equal(await input.inputValue(), '220');

  // Memory keys.
  await key('Memory store');
  await expectText(win.locator('.calc-mem'), 'M = 220');
  await key('Clear');
  await key('5');
  await key('Memory add');
  await expectText(win.locator('.calc-mem'), 'M = 225');
  await key('Clear');
  await key('Memory recall');
  assert.equal(await input.inputValue(), '225');

  // Errors are said, not thrown, and the text stays.
  await key('Clear');
  await os.type(input, '1/0', 30);
  await input.press('Enter');
  await expectText(win.locator('.calc-preview'), 'Cannot divide by zero');
  assert.equal(await input.inputValue(), '1/0');
  // Escape clears the entry, from the field or from a key that has the focus.
  await input.press('Escape');
  assert.equal(await input.inputValue(), '');
  await os.type(input, '8', 30);
  await win.getByRole('tab', { name: 'Calculate' }).focus();
  await page.keyboard.press('Escape');
  assert.equal(await input.inputValue(), '');

  // Typing works while a key, not the field, has the focus.
  await key('Clear');
  await win.getByRole('tab', { name: 'Calculate' }).focus();
  await page.keyboard.type('6*7');
  assert.equal(await input.inputValue(), '6*7');

  // Scientific keys and the angle unit.
  await key('Clear');
  await win.getByRole('tab', { name: 'Scientific' }).click();
  for (const k of ['sin', '3', '0', ')', 'Equals']) await key(k);
  assert.equal(await input.inputValue(), '0.5');
  await win.getByRole('tab', { name: 'RAD' }).click();
  await key('Clear');
  for (const k of ['cos', 'Pi', ')', 'Equals']) await key(k);
  assert.equal(await input.inputValue(), '-1');
  await key('Square');
  assert.equal(await input.inputValue(), '(-1)^2');
  await win.getByRole('tab', { name: 'DEG' }).click();
  await os.shot('calculator-scientific');

  // History: click the result to insert it, the sum to edit it again.
  await key('Clear');
  await win.locator('.calc-history-result', { hasText: '= 56' }).click();
  assert.equal(await input.inputValue(), '56');
  await win.locator('.calc-history-expr', { hasText: '200+10%' }).click();
  assert.equal(await input.inputValue(), '200+10%');

  // Right-click a history line, or press Delete on it, to remove it.
  const lines = await win.locator('.calc-history li').count();
  await win.locator('.calc-history li').last().click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Remove from history' }).click();
  await until(async () => (await win.locator('.calc-history li').count()) === lines - 1, 'removed by menu');
  await win.locator('.calc-history li').last().locator('button').first().focus();
  await page.keyboard.press('Delete');
  await until(async () => (await win.locator('.calc-history li').count()) === lines - 2, 'removed by key');

  // Everything survives a reload.
  await sleep(600);
  await page.reload();
  win = page.locator('.window[data-app="calculator"]');
  await win.locator('.calc-history-expr', { hasText: '200+10%' }).waitFor();
  await expectText(win.locator('.calc-mem'), 'M = 225');
  assert.equal(await win.getByRole('tab', { name: 'Scientific' }).getAttribute('aria-selected'), 'true');
  assert.equal(await win.getByLabel('Expression').inputValue(), '200+10%');

  // Arrows walk the history; clearing it can be undone.
  const field = win.getByLabel('Expression');
  await field.click();
  await field.fill('');
  await field.press('ArrowUp');
  const newest = await win.locator('.calc-history-expr').first().innerText();
  assert.equal(await field.inputValue(), newest);
  const count = await win.locator('.calc-history li').count();
  await win.getByRole('button', { name: 'Clear history' }).click();
  await until(async () => (await win.locator('.calc-history li').count()) === 0, 'cleared');
  await page.getByRole('button', { name: 'Undo' }).last().click();
  await until(async () => (await win.locator('.calc-history li').count()) === count, 'history back');

  // Programmer.
  await win.getByRole('tab', { name: 'Programmer' }).click();
  const prog = win.getByLabel('Integer expression');
  await os.type(prog, '255', 40);
  await expectText(win.locator('[data-base="HEX"]'), 'FF');
  await expectText(win.locator('[data-base="BIN"]'), '1111 1111');
  await win.getByRole('radio', { name: /HEX/ }).click();
  assert.equal(await prog.inputValue(), 'FF');
  await win.getByRole('button', { name: 'AND', exact: true }).click();
  await win.getByRole('button', { name: '3', exact: true }).click();
  await prog.press('Enter');
  assert.equal(await prog.inputValue(), '3');
  await win.getByRole('button', { name: 'Bit 4', exact: true }).click();
  assert.equal(await prog.inputValue(), '13');
  await expectText(win.locator('[data-base="DEC"]'), '19');
  await os.shot('calculator-programmer');
  await win.getByRole('radio', { name: /DEC/ }).click();
  await prog.fill('');
  await os.type(prog, '1<<4 OR 1', 30);
  await prog.press('Enter');
  assert.equal(await prog.inputValue(), '17');
  await win.getByRole('tab', { name: '8-bit' }).click();
  await win.getByRole('tab', { name: 'Unsigned' }).click();
  await prog.fill('200+100');
  await prog.press('Enter');
  assert.equal(await prog.inputValue(), '44');

  // Converter.
  await win.getByRole('tab', { name: 'Convert' }).click();
  await expectText(win.getByLabel('To value'), '0.621371192237');
  await win.getByRole('tab', { name: 'Temperature' }).click();
  await win.getByLabel('From value').fill('');
  await os.type(win.getByLabel('From value'), '100', 40);
  assert.equal(await win.getByLabel('To value').inputValue(), '212');
  await win.getByLabel('To value').fill('32');
  assert.equal(await win.getByLabel('From value').inputValue(), '0');
  await win.getByRole('button', { name: 'Swap units' }).click();
  assert.equal(await win.getByLabel('From unit').inputValue(), 'F');
  await os.shot('calculator-convert');
  await win.getByRole('button', { name: 'Copy result' }).click();
  await page.locator('.toast', { hasText: /Copied|would not allow/ }).first().waitFor();

  // Dates.
  await win.getByRole('tab', { name: 'Dates' }).click();
  await win.getByLabel('From').fill('2026-01-01');
  await win.getByLabel('To', { exact: true }).fill('2026-03-01');
  await expectText(win.getByTestId('gap'), '59 days');
  await win.getByLabel('Start date').fill('2026-12-29');
  await win.getByLabel('Days').fill('5');
  await expectText(win.getByTestId('result-date'), '3 January 2027').catch(async () => expectText(win.getByTestId('result-date'), 'January 3, 2027'));
  await os.shot('calculator-dates');

  // Graph: two curves, zoom, pan, trace.
  await win.getByRole('tab', { name: 'Graph' }).click();
  await win.getByRole('button', { name: 'Add function' }).click();
  await os.type(win.getByLabel('Function 2'), 'x^2/4 - 3', 40);
  const canvas = win.locator('canvas');
  const scale = () => canvas.getAttribute('data-scale').then(Number);
  await win.getByRole('button', { name: 'Zoom in' }).click();
  await until(async () => (await scale()) > 50, 'zoomed in');
  await win.getByRole('button', { name: 'Reset view' }).click();
  await until(async () => (await scale()) === 40, 'reset');
  const box = await canvas.boundingBox();
  const centre = [box.x + box.width / 2, box.y + box.height / 2];
  await page.mouse.move(...centre);
  await page.mouse.wheel(0, 300);
  await until(async () => (await scale()) < 40, 'wheel zoom');
  await page.mouse.down();
  await page.mouse.move(centre[0] + 60, centre[1], { steps: 5 });
  await page.mouse.up();
  await until(async () => Number(await canvas.getAttribute('data-cx')) < 0, 'panned');
  await page.mouse.move(centre[0] + 100, centre[1]);
  await expectText(win.locator('.calc-trace'), /y1 = .*y2 = /s);
  await win.getByRole('button', { name: 'Reset view' }).click();
  await win.getByText('Zeros, peaks and crossings').click();
  await expectText(win.locator('.calc-points'), '(3.4641, 0)');
  await expectText(win.locator('.calc-points'), 'y2 minimum (0, -3)');
  await win.locator('.calc-points button', { hasText: 'y2 minimum' }).click();
  await until(async () => Number(await canvas.getAttribute('data-cy')) === -3, 'centred on the point');
  await win.getByRole('button', { name: 'Reset view' }).click();
  await page.mouse.move(centre[0] + 100, centre[1]);
  await os.shot('calculator-graph');

  // Light theme and a small window.
  await os.api('PATCH', '/api/settings', { theme: 'light' });
  await page.reload();
  win = page.locator('.window[data-app="calculator"]');
  await win.locator('canvas').waitFor();
  await sleep(400);
  await os.shot('calculator-graph-light');
  await page.evaluate(() => Object.assign(document.querySelector('.window[data-app="calculator"]').style, { width: '380px', height: '600px' }));
  await sleep(300);
  await os.shot('calculator-graph-narrow');
  for (const [tab, name] of [['Calculate', 'calc'], ['Programmer', 'programmer'], ['Convert', 'convert'], ['Dates', 'dates']]) {
    await win.getByRole('tab', { name: tab }).click();
    await sleep(250);
    await os.shot(`calculator-${name}-narrow`);
  }
  await win.getByRole('tab', { name: 'Calculate' }).click();
  await win.getByRole('tab', { name: 'Standard' }).click();
  await win.getByRole('button', { name: 'History', exact: true }).click();
  await win.locator('.calc-history-expr').first().waitFor();
  await os.shot('calculator-history-narrow');
  await page.keyboard.press('Escape');
  await win.locator('.calc-history').waitFor({ state: 'detached' });
});
console.log('calculator ok');
