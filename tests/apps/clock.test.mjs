import { withOS, expectText, assert, until, sleep } from '../harness.mjs';
import { span, nextOccurrence, untilText, daysText, zoneTime, offsetText, nextPhase, findCities } from '../../public/apps/clock/time.js';

// ---- time sums on their own ----
assert.equal(span(65000), '01:05');
assert.equal(span(3661000), '1:01:01');
assert.equal(span(1234, { hundredths: true }), '00:01.23');
assert.equal(span(59001, { up: true }), '01:00');
const monday8 = new Date(2026, 11, 28, 8, 0).getTime();
assert.equal(new Date(nextOccurrence('09:00', [], monday8)).getDate(), 28);
assert.equal(new Date(nextOccurrence('07:00', [], monday8)).getDate(), 29);
assert.equal(new Date(nextOccurrence('08:00', [1], monday8)).getDate(), 4); // strictly later: next Monday
assert.equal(new Date(nextOccurrence('07:00', [0, 6], monday8)).getDay(), 6);
assert.equal(untilText(7 * 3600000 + 12 * 60000), 'in 7 h 12 min');
assert.equal(daysText([1, 2, 3, 4, 5]), 'Weekdays');
assert.equal(daysText([3, 1]), 'Mon, Wed');
assert.equal(zoneTime('Asia/Tokyo', Date.UTC(2026, 0, 1, 0, 0)).hour, 9);
assert.equal(zoneTime('Asia/Kolkata', Date.UTC(2026, 0, 1, 0, 0)).offset, 330);
assert.equal(offsetText(-90), '1 h 30 min behind');
assert.deepEqual(nextPhase('focus', 3, 4), { phase: 'long', count: 4 });
assert.deepEqual(nextPhase('long', 4, 4), { phase: 'focus', count: 0 });
assert.equal(findCities('toky')[0].zone, 'Asia/Tokyo');
assert.equal(findCities('sao p')[0].name, 'São Paulo');

await withOS(async (os) => {
  const { page } = os;
  await os.register('ada');
  let win = await os.open('clock');
  const reminders = async () => (await os.api('GET', '/api/reminders')).data.map((r) => r.id);
  const docs = async (name) => (await os.api('GET', `/api/db/${name}`)).data;
  const reload = async () => {
    await sleep(500);
    await page.reload();
    win = page.locator('.window[data-app="clock"]');
    await win.locator('.clock-tabs').waitFor();
  };
  const tab = (name) => win.getByRole('tab', { name }).click();

  await expectText(win.getByTestId('digital'), /\d\d:\d\d:\d\d/);
  await os.shot('clock-face');

  // World clocks.
  await tab('World');
  await os.type(win.getByLabel('Add a city'), 'toky', 50);
  await win.getByLabel('Add a city').press('Enter');
  await os.type(win.getByLabel('Add a city'), 'new y', 50);
  await win.getByRole('option', { name: /New York/ }).click();
  await expectText(win.locator('.clock-city').first(), /Tokyo[\s\S]*ahead/);
  assert.equal(await win.locator('.clock-city').count(), 2);
  await win.getByRole('button', { name: 'Remove Tokyo' }).click();
  await until(async () => (await win.locator('.clock-city').count()) === 1, 'removed');
  await page.getByRole('button', { name: 'Undo' }).last().click();
  await until(async () => (await win.locator('.clock-city').count()) === 2, 'undone');
  await win.getByRole('button', { name: 'Move New York up' }).click();
  await os.type(win.getByLabel('Add a city'), 'par', 50);
  await win.getByRole('option', { name: /Paris/ }).waitFor();
  await win.getByLabel('Add a city').press('Escape');
  await win.getByRole('option').first().waitFor({ state: 'detached' });
  assert.equal(await win.getByLabel('Add a city').inputValue(), 'par');
  await win.getByLabel('Add a city').fill('');
  await win.locator('.clock-city', { hasText: 'New York' }).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Move down' }).click();
  await expectText(win.locator('.clock-city').first(), 'Tokyo');
  await win.getByRole('button', { name: 'Move New York up' }).click();
  await win.locator('#clock-shift').fill('180');
  await expectText(win.locator('.clock-shift'), 'your time (+3 h)');
  await win.getByRole('button', { name: 'Now', exact: true }).click();
  await reload();
  await expectText(win.locator('.clock-city').first(), 'New York');
  await os.shot('clock-world');

  // Alarms: repeat days become weekly reminders on the server.
  await tab('Alarms');
  await win.getByLabel('Alarm time').fill('07:30');
  await os.type(win.getByLabel('Alarm label'), 'Morning walk', 50);
  await win.getByRole('button', { name: 'Mon', exact: true }).click();
  await win.getByRole('button', { name: 'Wed', exact: true }).click();
  await win.getByRole('button', { name: 'Add alarm' }).click();
  await expectText(win.locator('.clock-alarm'), 'Mon, Wed');
  await until(async () => (await reminders()).filter((r) => r.startsWith('clock.alarm.')).length === 2, 'weekly reminders');
  await win.locator('.clock-alarm .switch input').click();
  await until(async () => (await reminders()).length === 0, 'off means no reminders');
  await win.locator('.clock-alarm .switch input').click();
  await until(async () => (await reminders()).length === 2, 'on again');
  await win.getByRole('button', { name: 'Delete the 07:30 alarm' }).click();
  await until(async () => (await docs('alarms')).length === 0 && (await reminders()).length === 0, 'deleted');
  await page.getByRole('button', { name: 'Undo' }).last().click();
  await until(async () => (await docs('alarms')).length === 1 && (await reminders()).length === 2, 'restored');

  // Editing keeps one alarm.
  await win.locator('.clock-alarm-main').click();
  await win.getByLabel('Alarm label').fill('Long walk');
  await win.getByRole('button', { name: 'Save alarm' }).click();
  await expectText(win.locator('.clock-alarm'), 'Long walk');
  assert.equal((await docs('alarms')).length, 1);

  // A due alarm rings, snoozes and stops. (Its time is moved to now rather than waiting for it.)
  const once = (await os.api('POST', '/api/db/alarms', { time: '06:00', label: 'Feed the cat', days: [], enabled: true, snoozed: false, nextAt: Date.now() + 800 })).data;
  const ringing = win.getByRole('alertdialog', { name: 'Feed the cat' });
  await ringing.waitFor();
  await os.shot('clock-ringing');
  await ringing.getByRole('button', { name: /Snooze 5 min/ }).click();
  await ringing.waitFor({ state: 'detached' });
  await until(async () => (await reminders()).includes(`clock.alarm.${once.id}.snooze`), 'snooze reminder');
  await expectText(win.locator(`[data-alarm="${once.id}"]`), 'Snoozed');
  await os.api('PATCH', `/api/db/alarms/${once.id}`, { nextAt: Date.now() });
  await ringing.getByRole('button', { name: 'Stop' }).click();
  await until(async () => (await docs('alarms')).find((a) => a.id === once.id).enabled === false, 'one-off switches off');
  await until(async () => !(await reminders()).some((r) => r.includes(once.id)), 'no reminder left');
  await os.shot('clock-alarms');

  // Timers: presets, pause, and one that finishes.
  await tab('Timers');
  await win.getByRole('button', { name: '10 min', exact: true }).click();
  const ten = win.locator('.clock-timer', { hasText: '10 min' });
  await ten.waitFor();
  await until(async () => (await reminders()).some((r) => r.startsWith('clock.timer.')), 'timer reminder');
  await ten.getByRole('button', { name: 'Pause' }).click();
  await until(async () => !(await reminders()).some((r) => r.startsWith('clock.timer.')), 'paused: no reminder');
  await ten.getByRole('button', { name: 'Resume' }).click();
  await ten.getByRole('button', { name: '1 min' }).click();
  await expectText(ten.locator('.clock-remaining'), /^1[01]:/);
  await os.type(win.getByLabel('Timer name'), 'Egg', 50);
  await win.getByLabel('Seconds').fill('3');
  await win.getByRole('button', { name: 'Start timer' }).click();
  const egg = win.getByRole('alertdialog', { name: /Egg/ });
  await egg.waitFor();
  await until(async () => (await os.api('GET', '/api/notifications')).data.some((n) => n.title.startsWith('Egg')), 'server notification', 8000);
  await os.shot('clock-timers');
  await egg.getByRole('button', { name: 'Stop' }).click();
  await egg.waitFor({ state: 'detached' });
  await win.getByLabel('Minutes').fill('2');
  await win.getByRole('button', { name: 'Save as preset' }).click();
  await win.locator('.clock-timer', { hasText: 'Egg' }).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await until(async () => (await docs('timers')).length === 1, 'deleted from the menu');
  await reload();
  await expectText(win.locator('.clock-timer', { hasText: '10 min' }).locator('.clock-remaining'), /^1[01]:/);
  await win.getByRole('button', { name: '02:00', exact: true }).click();
  await win.locator('.clock-timer', { hasText: '02:00' }).waitFor();

  // "90 minutes" is a fine thing to type.
  await win.getByLabel('Minutes').fill('90');
  await win.getByRole('button', { name: 'Start timer' }).click();
  const long = win.locator('.clock-timer', { hasText: '1:30:00' });
  await long.waitFor();
  await long.getByRole('button', { name: /Delete timer/ }).click();
  await long.waitFor({ state: 'detached' });

  // A timer ringing while someone types leaves their words and their cursor alone.
  await win.getByLabel('Seconds').fill('2');
  await win.getByRole('button', { name: 'Start timer' }).click();
  await tab('Alarms');
  const label = win.getByLabel('Alarm label');
  await os.type(label, 'Call the ', 60);
  await win.getByRole('alertdialog', { name: /00:02/ }).waitFor();
  await page.keyboard.type('plumber', { delay: 60 });
  assert.equal(await label.inputValue(), 'Call the plumber');
  await win.getByRole('alertdialog', { name: /00:02/ }).getByRole('button', { name: 'Stop' }).click();
  await label.fill('');

  // Stopwatch: keys, laps, and a reload while running.
  await tab('Stopwatch');
  await page.keyboard.press('Space');
  await sleep(400);
  await page.keyboard.press('l');
  await sleep(700);
  await page.keyboard.press('l');
  await until(async () => (await win.locator('.clock-laps tbody tr').count()) === 2, 'two laps');
  await reload();
  const readout = win.getByRole('timer', { name: 'Elapsed time' });
  const first = await readout.innerText();
  await sleep(300);
  assert.notEqual(await readout.innerText(), first, 'still running after a reload');
  await win.getByRole('button', { name: 'Stop', exact: true }).click();
  const stopped = await readout.innerText();
  await sleep(300);
  assert.equal(await readout.innerText(), stopped);
  await expectText(win.locator('.clock-laps'), 'fastest');
  await os.shot('clock-stopwatch');
  await win.getByRole('button', { name: 'Copy laps' }).click();
  await page.locator('.toast', { hasText: /copied|would not allow/i }).first().waitFor();
  await win.getByRole('button', { name: 'Reset' }).click();
  await expectText(readout, '00:00.00');

  // Focus: a running round reminds, pauses, and is logged when it ends.
  await tab('Focus');
  await os.type(win.getByLabel('What are you working on?'), 'Write the report', 50);
  await win.getByRole('button', { name: 'Start focus' }).click();
  await until(async () => (await reminders()).includes('clock.focus'), 'focus reminder');
  await win.getByRole('button', { name: 'Pause' }).click();
  await until(async () => !(await reminders()).includes('clock.focus'), 'paused');
  await win.getByRole('button', { name: 'Resume' }).click();
  await win.getByRole('button', { name: 'Finish early' }).click(); // under a minute: nothing to log
  await page.locator('.toast', { hasText: 'nothing to log' }).waitFor();
  await win.getByRole('button', { name: 'Reset' }).click();
  await win.getByRole('button', { name: 'Skip' }).click();
  await expectText(win.locator('.clock-ring'), 'Short break');
  await win.getByLabel('0 of 4 rounds done').waitFor();
  await win.getByRole('button', { name: 'Skip' }).click();
  await expectText(win.locator('.clock-ring'), 'Focus');
  await win.getByRole('button', { name: 'Lengths' }).click();
  await win.getByLabel('Focus (min)').fill('30');
  await win.getByLabel('Focus (min)').press('Tab');
  await expectText(win.locator('.clock-ring-time'), '30:00');
  await sleep(500);
  const prefs = (await os.api('GET', '/api/prefs/clock')).data;
  const due = Date.now() + 2500;
  await os.api('PUT', '/api/prefs/clock', { ...prefs, focus: { phase: 'focus', state: 'running', count: 0, label: 'Write the report', length: 30 * 60000, startedAt: Date.now() - 30 * 60000, endsAt: due } });
  await os.api('PUT', '/api/reminders/clock.focus', { app: 'clock', at: due, title: 'Focus session done', body: 'Time for a break.' });
  await page.reload();
  win = page.locator('.window[data-app="clock"]');
  await win.getByRole('alertdialog', { name: 'Focus session done' }).waitFor();
  await expectText(win.getByTestId('daily'), '30 min · 1 session');
  await expectText(win.locator('.clock-ring'), 'Short break');
  assert.equal((await docs('focussessions')).length, 1);
  // The notification still goes out although the open app noticed the end first.
  await until(async () => (await os.api('GET', '/api/notifications')).data.some((n) => n.title === 'Focus session done'), 'focus notification');
  await os.shot('clock-focus');
  await win.getByRole('button', { name: 'Dismiss' }).click();
  await win.getByRole('button', { name: 'Remove session Write the report' }).click();
  await expectText(win.getByTestId('daily'), '0 min · 0 sessions');
  await page.getByRole('button', { name: 'Undo' }).last().click();
  await expectText(win.getByTestId('daily'), '30 min · 1 session');

  // A round that ends while the screen is locked is still logged, once, after unlocking.
  await sleep(600); // let the app save "dismissed" before the preferences are written over
  const before = (await os.api('GET', '/api/prefs/clock')).data;
  await os.api('PUT', '/api/prefs/clock', { ...before, focus: { phase: 'focus', state: 'running', count: 1, label: 'Locked round', length: 25 * 60000, startedAt: Date.now() - 25 * 60000, endsAt: Date.now() + 3000 } });
  await page.reload();
  await page.locator('.window[data-app="clock"] .clock-tabs').waitFor();
  await page.keyboard.press('Alt+l');
  await page.getByRole('button', { name: 'Unlock' }).waitFor();
  await sleep(4500);
  await page.getByLabel('Password').fill('secret1');
  await page.getByRole('button', { name: 'Unlock' }).click();
  await until(async () => (await docs('focussessions')).length === 2, 'logged after unlocking', 9000);
  await sleep(3500);
  assert.equal((await docs('focussessions')).length, 2);
  win = page.locator('.window[data-app="clock"]');
  await expectText(win.getByTestId('daily'), '55 min · 2 sessions');
  await win.getByRole('button', { name: 'Dismiss' }).click();
  // A session from an earlier day, opened the way Rings and search do it.
  const earlier = (await os.api('POST', '/api/db/focussessions', { date: '2026-01-05', start: '09:10', at: Date.parse('2026-01-05T09:35'), minutes: 25, label: 'Old work' })).data;
  await os.open('clock', { id: earlier.id, collection: 'focussessions' });
  await expectText(win.locator('.clock-session.mark'), 'Old work');
  await expectText(win.getByTestId('daily'), '25 min · 1 session');
  await win.getByRole('button', { name: 'Back to today' }).click();
  await expectText(win.getByTestId('daily'), '55 min · 2 sessions');

  // Light theme and a narrow window.
  await os.api('PATCH', '/api/settings', { theme: 'light' });
  await reload();
  await os.shot('clock-focus-light');
  await page.evaluate(() => Object.assign(document.querySelector('.window[data-app="clock"]').style, { width: '380px', height: '640px' }));
  for (const name of ['Clock', 'World', 'Alarms', 'Timers', 'Stopwatch', 'Focus']) {
    await tab(name);
    await sleep(250);
    await os.shot(`clock-${name.toLowerCase()}-narrow`);
  }
});
console.log('clock ok');
