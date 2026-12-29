// Calendar: the pure logic in Node first, then every feature clicked through in a real browser.
import { readFile } from 'node:fs/promises';
import { withOS, expectText, assert, until, sleep } from '../harness.mjs';
import { addDays, addMonths, defaultTimes, parseTime, toISO, weekNumber, weekdayOf } from '../../public/apps/calendar/dates.js';
import { birthdaysIn, normalize, occurrencesIn, planDelete, planEdit, plannedReminders, repeatLabel, searchEvents } from '../../public/apps/calendar/model.js';
import { columns, fit, lanes } from '../../public/apps/calendar/layout.js';
import { parseQuick } from '../../public/apps/calendar/quickadd.js';
import { parseICS, toICS } from '../../public/apps/calendar/ics.js';

// ---------------------------------------------------------------- dates

assert.equal(addDays('2026-12-31', 1), '2027-01-01');
assert.equal(addMonths('2026-01-31', 1), '2026-02-28');
assert.equal(addMonths('2026-01-31', 2, 31), '2026-03-31');
assert.equal(weekNumber('2027-01-01'), 53);
assert.equal(parseTime('9pm'), '21:00');
assert.equal(parseTime('12:30 a.m.'), '00:30');
assert.equal(parseTime('0930'), '09:30');
assert.equal(parseTime('25:00'), null);
const nowA = new Date(2026, 11, 29, 14, 20).getTime();
assert.deepEqual(defaultTimes('2026-12-29', nowA), { date: '2026-12-29', start: '15:00', endDate: '2026-12-29', end: '16:00' });
assert.equal(defaultTimes('2027-01-04', nowA).start, '09:00');
assert.equal(defaultTimes('2026-12-29', new Date(2026, 11, 29, 23, 31).getTime()).start, '23:35');

// ---------------------------------------------------------------- repeats

const ev = (o) => normalize({ id: 'e1', title: 'E', date: '2026-12-29', start: '10:00', end: '11:00', ...o });
const dates = (e, from, to) => occurrencesIn(e, from, to).map((o) => o.date);
assert.deepEqual(dates(ev({ repeat: 'daily', until: '2027-01-02' }), '2026-12-31', '2027-02-01'), ['2026-12-31', '2027-01-01', '2027-01-02']);
assert.deepEqual(dates(ev({ repeat: 'weekly' }), '2027-01-01', '2027-01-20'), ['2027-01-05', '2027-01-12', '2027-01-19']);
assert.deepEqual(dates(ev({ repeat: 'weekly', weekdays: [1, 2, 4], every: 2 }), '2026-12-28', '2027-01-20'), ['2026-12-29', '2026-12-31', '2027-01-11', '2027-01-12', '2027-01-14']);
assert.deepEqual(dates(ev({ date: '2027-01-31', repeat: 'monthly' }), '2027-02-01', '2027-04-30'), ['2027-02-28', '2027-03-31', '2027-04-30']);
assert.deepEqual(dates(ev({ date: '2028-02-29', repeat: 'yearly' }), '2029-01-01', '2029-12-31'), ['2029-02-28']);
assert.deepEqual(dates(ev({ repeat: 'daily', skip: ['2026-12-30'] }), '2026-12-29', '2026-12-31'), ['2026-12-29', '2026-12-31']);
assert.deepEqual(dates(ev({ endDate: '2026-12-31', allDay: true }), '2026-12-31', '2027-01-05'), ['2026-12-29']);
assert.equal(repeatLabel(ev({ repeat: 'weekly', weekdays: [1, 2, 3, 4, 5] })), 'Every weekday');
assert.equal(ev({ start: '22:00', end: '01:00' }).endDate, '2026-12-30');
assert.equal(normalize({ id: 'x', date: 'soon' }), null);

// ---------------------------------------------------------------- editing a series

let n = 0;
const newId = () => `new${++n}`;
const weekly = ev({ repeat: 'weekly' });
const moved = { ...weekly, date: '2027-01-06', endDate: '2027-01-06', start: '12:00', end: '13:00' };
let plan = planEdit(weekly, '2027-01-05', moved, 'all', newId);
assert.equal(plan[0].after.date, '2026-12-30');
assert.equal(plan[0].after.start, '12:00');
plan = planEdit(weekly, '2027-01-05', moved, 'one', newId);
assert.deepEqual(plan[0].after.skip, ['2027-01-05']);
assert.equal(plan[1].after.date, '2027-01-06');
assert.equal(plan[1].after.repeat, null);
plan = planEdit(weekly, '2027-01-05', moved, 'following', newId);
assert.equal(plan[0].after.until, '2027-01-04');
assert.equal(plan[1].after.repeat, 'weekly');
assert.equal(planDelete(weekly, '2026-12-29', 'following')[0].after, null);
assert.equal(planDelete(weekly, '2027-01-05', 'following')[0].after.until, '2027-01-04');
assert.deepEqual(planDelete(weekly, '2027-01-05', 'one')[0].after.skip, ['2027-01-05']);
assert.equal(planDelete(ev({ repeat: 'daily', until: '2026-12-29' }), '2026-12-29', 'one')[0].after, null);

// ---------------------------------------------------------------- layout

const cols = columns([{ from: 600, to: 660 }, { from: 630, to: 720 }, { from: 660, to: 690 }, { from: 800, to: 860 }]);
assert.deepEqual(cols.map((c) => [c.col, c.cols]), [[0, 2], [1, 2], [0, 2], [0, 1]]);
const row = ['2026-12-28', '2026-12-29', '2026-12-30'];
const placed = lanes([
  { date: '2026-12-29', endDate: '2026-12-29', title: 'b', allDay: false, start: '09:00' },
  { date: '2026-12-28', endDate: '2026-12-30', title: 'a', allDay: true },
  { date: '2026-12-29', endDate: '2026-12-29', title: 'c', allDay: false, start: '10:00' },
], row);
assert.deepEqual(placed.map((p) => [p.item.title, p.lane]), [['a', 0], ['b', 1], ['c', 2]]);
assert.deepEqual(fit(placed, 2, 3).more, [0, 2, 0]);
assert.equal(fit(placed, 3, 3).shown.length, 3);

// ---------------------------------------------------------------- quick add (Tuesday 29 December 2026, 14:20)

const q = (text, o) => parseQuick(text, { now: nowA, ...o });
const brief = (r) => [r.title, r.date, r.endDate, r.allDay ? 'all day' : `${r.start}-${r.end}`].join(' | ');
assert.equal(brief(q('Lunch with Sam fri 13:00')), 'Lunch with Sam | 2027-01-01 | 2027-01-01 | 13:00-14:00');
assert.equal(brief(q('Dentist tomorrow 9am')), 'Dentist | 2026-12-30 | 2026-12-30 | 09:00-10:00');
assert.equal(brief(q('Call mum at 6')), 'Call mum | 2026-12-29 | 2026-12-29 | 18:00-19:00');
assert.equal(brief(q('Standup 9:15')), 'Standup | 2026-12-30 | 2026-12-30 | 09:15-10:15');
assert.equal(brief(q('Dinner at 8 fri')), 'Dinner | 2027-01-01 | 2027-01-01 | 20:00-21:00');
assert.equal(brief(q('Breakfast at 8 fri')), 'Breakfast | 2027-01-01 | 2027-01-01 | 08:00-09:00');
assert.equal(brief(q('Team sync every 2 weeks on tue 10:00')), 'Team sync | 2027-01-05 | 2027-01-05 | 10:00-11:00');
assert.equal(brief(q('Buy 2 tickets for version 1.5')), 'Buy 2 tickets for version 1.5 | 2026-12-29 | 2026-12-29 | 15:00-16:00');
assert.equal(brief(q('Read chapters 3-4')), 'Read chapters 3-4 | 2026-12-29 | 2026-12-29 | 15:00-16:00');
assert.equal(brief(q('Trip to the coast 5-8 jan')), 'Trip to the coast | 2027-01-05 | 2027-01-08 | all day');
assert.equal(brief(q('Conference jan 12 to 14')), 'Conference | 2027-01-12 | 2027-01-14 | all day');
assert.equal(brief(q('Review 2-3:30pm thu')), 'Review | 2026-12-31 | 2026-12-31 | 14:00-15:30');
assert.equal(brief(q('Shift from 9 to 5 on monday')), 'Shift | 2027-01-04 | 2027-01-04 | 09:00-17:00');
assert.equal(brief(q('Brunch 11-1pm sun')), 'Brunch | 2027-01-03 | 2027-01-03 | 11:00-13:00');
assert.equal(brief(q('Workshop 15 January 10:00 for 3 hours')), 'Workshop | 2027-01-15 | 2027-01-15 | 10:00-13:00');
assert.equal(brief(q('Night train 2027-02-01 23:00 for 2h')), 'Night train | 2027-02-01 | 2027-02-02 | 23:00-01:00');
assert.equal(brief(q('Holiday for 5 days 12/3')), 'Holiday | 2027-03-12 | 2027-03-16 | all day');
assert.equal(brief(q('Holiday 12/3', { monthFirst: true })), 'Holiday | 2027-12-03 | 2027-12-03 | all day');
assert.equal(brief(q('Buy a present')), 'Buy a present | 2026-12-29 | 2026-12-29 | 15:00-16:00');
assert.equal(brief(q('Plan the sun room', { date: '2027-01-09' })), 'Plan the sun room | 2027-01-09 | 2027-01-09 | 09:00-10:00');
assert.equal(brief(q('Dinner tonight')), 'Dinner | 2026-12-29 | 2026-12-29 | 20:00-21:00');
assert.equal(brief(q('Yoga next fri evening')), 'Yoga | 2027-01-08 | 2027-01-08 | 18:00-19:00');
assert.equal(brief(q('Tea in 30 minutes')), 'Tea | 2026-12-29 | 2026-12-29 | 14:50-15:50');
let r = q('Gym every mon and wed 7-8am');
assert.equal(brief(r), 'Gym | 2026-12-30 | 2026-12-30 | 07:00-08:00');
assert.deepEqual([r.repeat, r.weekdays], ['weekly', [1, 3]]);
r = q('Water plants every 3 days until 30 jan');
assert.deepEqual([r.title, r.repeat, r.every, r.until, r.allDay], ['Water plants', 'daily', 3, '2027-01-30', true]);
r = q('Rent monthly on the 1st remind 1 day before');
assert.deepEqual([r.title, r.repeat, r.date, r.remind], ['Rent', 'monthly', '2027-01-01', 1440]);
r = q('Lunch with Ana @ Cafe Roma thu 12:30');
assert.deepEqual([r.title, r.location, r.date, r.start], ['Lunch with Ana', 'Cafe Roma', '2026-12-31', '12:30']);
r = q('Lunch 13:00 @ Cafe Roma');
assert.deepEqual([r.title, r.location, r.start], ['Lunch', 'Cafe Roma', '13:00']);
r = q('Email sam@example.com about version 2.5 tomorrow');
assert.deepEqual([r.title, r.date, r.allDay], ['Email sam@example.com about version 2.5', '2026-12-30', true]);
assert.equal(q('Sat exam prep fri 10:00').title, 'Sat exam prep');
assert.equal(q('Market sat').date, '2027-01-02');

// ---------------------------------------------------------------- iCalendar

const originals = [
  ev({ id: 'a', title: 'Semi; colons, and\nlines ' + 'é'.repeat(80), location: 'Room 1', notes: 'Bring: cake', color: '#e07a9d', remind: 10 }),
  ev({ id: 'b', date: '2027-01-31', allDay: true, repeat: 'monthly', remind: 1440 }),
  ev({ id: 'c', repeat: 'weekly', every: 2, weekdays: [2, 4], until: '2027-03-01', skip: ['2026-12-31'] }),
];
const ics = toICS(originals, { now: nowA });
assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\n') && ics.endsWith('END:VCALENDAR\r\n'));
assert.ok(ics.split('\r\n').every((l) => Buffer.byteLength(l) <= 75), 'lines folded');
assert.ok(ics.includes('BYMONTHDAY=28,29,30,31;BYSETPOS=-1'));
const back = parseICS(ics).events;
assert.equal(back.length, 3);
for (const [i, field] of ['title', 'date', 'endDate', 'allDay', 'start', 'end', 'location', 'notes', 'color', 'repeat', 'every', 'weekdays', 'until', 'skip', 'remind'].flatMap((f) => [0, 1, 2].map((i) => [i, f]))) {
  assert.deepEqual(back[i][field], originals[i][field], `round trip ${originals[i].id}.${field}`);
}
const foreign = parseICS([
  'BEGIN:VCALENDAR', 'BEGIN:VEVENT', 'UID:x1', 'SUMMARY:Zoned', 'DTSTART;TZID=America/New_York:20270110T120000', 'DURATION:PT90M', 'END:VEVENT',
  'BEGIN:VEVENT', 'UID:x2', 'SUMMARY:Utc', 'DTSTART:20270110T120000Z', 'DTEND:20270110T130000Z', 'RRULE:FREQ=DAILY;COUNT=3', 'END:VEVENT',
  'BEGIN:VEVENT', 'UID:x2', 'RECURRENCE-ID:20270111T120000Z', 'SUMMARY:Utc moved', 'DTSTART:20270111T150000Z', 'DTEND:20270111T160000Z', 'END:VEVENT',
  'BEGIN:VEVENT', 'UID:x3', 'SUMMARY:Second tuesday', 'DTSTART;VALUE=DATE:20270112', 'DTEND;VALUE=DATE:20270114', 'RRULE:FREQ=MONTHLY;BYDAY=2TU', 'END:VEVENT',
  'END:VCALENDAR',
].join('\r\n'));
const local = (utc) => new Date(utc).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
assert.equal(foreign.events[0].start, local('2027-01-10T17:00:00Z'));
assert.equal(foreign.events[1].start, local('2027-01-10T12:00:00Z'));
assert.equal(foreign.events[1].until, addDays(foreign.events[1].date, 2)); // COUNT=3, whatever the local date is
assert.deepEqual(foreign.events[1].skip, [addDays(foreign.events[1].date, 1)]);
assert.equal(foreign.events[2].title, 'Utc moved');
assert.deepEqual([foreign.events[3].date, foreign.events[3].endDate, foreign.events[3].repeat], ['2027-01-12', '2027-01-13', null]);
assert.equal(foreign.simplified, 1);
assert.throws(() => parseICS('hello'), /not an iCalendar/);

// ---------------------------------------------------------------- birthdays, search, reminders

assert.deepEqual(birthdaysIn([{ id: 'c1', name: 'Ada', birthday: '1990-12-31' }, { id: 'c2', name: 'Leap', birthday: '--02-29' }], '2026-12-01', '2027-03-01').map((b) => [b.title, b.date, b.age]), [['Ada', '2026-12-31', 36], ['Leap', '2027-02-28', null]]);
const found = searchEvents([ev({ id: 's1', title: 'Old lunch', date: '2026-01-01' }), ev({ id: 's2', title: 'Lunch', repeat: 'weekly', date: '2026-12-01' }), ev({ id: 's3', title: 'Lunch far', date: '2027-05-01' })], 'lunch', '2026-12-29');
assert.deepEqual(found.map((f) => [f.id, f.date, f.past]), [['s2', '2026-12-29', false], ['s3', '2027-05-01', false], ['s1', '2026-01-01', true]]);
const planned = plannedReminders([
  ev({ id: 'r1', date: '2026-12-29', start: '18:00', remind: 30 }),
  ev({ id: 'r2', repeat: 'daily', start: '09:00', end: '10:00', remind: 0 }),
  ev({ id: 'r3', repeat: 'weekly', weekdays: [2, 4], remind: 10 }),
  ev({ id: 'r4', date: '2026-12-01', remind: 10 }),
], nowA);
assert.equal(planned.get('cal-r1').at, new Date(2026, 11, 29, 17, 30).getTime());
assert.equal(planned.get('cal-r1').body, 'Today at 18:00');
assert.deepEqual([planned.get('cal-r2').at, planned.get('cal-r2').repeat], [new Date(2026, 11, 30, 9, 0).getTime(), 'daily']);
assert.ok(planned.has('cal-r3.2026-12-31') && !planned.has('cal-r4'));
assert.equal(weekdayOf(toISO(nowA)), 2);
console.log('calendar logic ok');

// ================================================================ in the browser

const today = toISO(Date.now());
const month = addMonths(`${today.slice(0, 8)}01`, 2); // a month wholly in the future
const D = (n) => addDays(month, n - 1);
// A Monday early in that month: Mon–Fri around it share one week row whatever day the week starts on.
const mon = addDays(D(8), (8 - weekdayOf(D(8))) % 7);
const [MON, TUE, WED, THU] = [0, 1, 2, 3].map((n) => addDays(mon, n));
const mon2 = addDays(mon, 7);
const monthName = new Date(`${month}T12:00`).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
const monthShort = new Date(`${month}T12:00`).toLocaleDateString('en-US', { month: 'short' }).toLowerCase();

await withOS(async (os) => {
  const { page } = os;
  await os.register('ada');
  await os.api('POST', '/api/db/tasks', { title: 'Send invoice', notes: '', done: false, doneAt: null, due: D(15), time: '', priority: 0, list: '', tags: [], subtasks: [], repeat: null, order: 1 });
  await os.api('POST', '/api/db/tasks', { title: 'Water the ferns', notes: '', done: false, doneAt: null, due: today, time: '', priority: 0, list: '', tags: [], subtasks: [], repeat: 'weekly', order: 2 });
  await os.api('POST', '/api/db/contacts', { name: 'Grace Hopper', email: '', birthday: `1906-${D(20).slice(5)}` });
  const win = await os.open('calendar');
  const editor = win.locator('.cal-editor');
  const events = async () => (await os.api('GET', '/api/db/events')).data;
  const find = async (title) => (await events()).find((e) => e.title === title);
  const cell = (date) => win.locator(`.cal-month .cal-cell[data-date="${date}"]`);
  const chip = (title) => win.locator('.cal-chip', { hasText: title });
  const toast = (text) => page.locator('.toast', { hasText: text }).last();
  const press = (k) => page.keyboard.press(k);
  const clickFree = async (date) => {
    const box = await cell(date).boundingBox();
    await page.mouse.click(box.x + 12, box.y + box.height - 6);
  };
  const center = async (locator) => { const b = await locator.boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
  const drag = async (a, b) => {
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.mouse.move(b.x, b.y, { steps: 12 });
    await page.mouse.up();
  };
  const field = (name) => editor.getByLabel(name, { exact: true });
  const save = () => editor.getByRole('button', { name: 'Save', exact: true }).click();
  const closed = () => editor.waitFor({ state: 'detached' });

  // ---------------------------------------------------------------- month view, keys, mini calendar
  await win.locator('.cal-month').waitFor();
  await expectText(win.locator('.cal-title'), new Date().toLocaleDateString('en-US', { month: 'long', year: 'numeric' }));
  await cell(today).locator('xpath=self::*[contains(@class,"today")]').waitFor();
  await press('ArrowRight');
  await press('ArrowRight');
  await expectText(win.locator('.cal-title'), monthName);
  await press('ArrowLeft');
  await win.getByRole('button', { name: 'Next month (→)' }).click();
  await expectText(win.locator('.cal-title'), monthName);
  await press('t');
  assert.equal(await cell(today).count(), 1);
  await win.getByRole('button', { name: 'Next month in the mini calendar' }).click();
  await win.getByRole('button', { name: 'Next month in the mini calendar' }).click();
  await win.locator(`[data-mini="${TUE}"]`).click();
  await expectText(win.locator('.cal-title'), monthName);
  await cell(TUE).locator('xpath=self::*[contains(@class,"selected")]').waitFor();

  // ---------------------------------------------------------------- click a day to create; typing is never interrupted
  await clickFree(TUE);
  await editor.waitFor();
  assert.equal(await field('Start date').inputValue(), TUE);
  assert.equal(await field('Start time').inputValue(), '09:00');
  assert.equal(await field('End time').inputValue(), '10:00');
  await os.type(field('Title'), 'Planning ');
  await sleep(5000);
  await field('Title').pressSequentially('session', { delay: 60 });
  assert.equal(await field('Title').inputValue(), 'Planning session');
  await field('Location').fill('Library');
  await field('Notes').fill('Bring the seed list');
  await field('Title').press('Enter');
  await closed();
  await cell(TUE).waitFor();
  await chip('Planning session').waitFor();
  let ev = await until(() => find('Planning session'), 'saved');
  assert.deepEqual([ev.date, ev.endDate, ev.start, ev.end, ev.location, ev.notes, ev.remind, ev.allDay], [TUE, TUE, '09:00', '10:00', 'Library', 'Bring the seed list', 10, false]);

  // ---------------------------------------------------------------- drag across days: a multi-day all-day event
  await drag(await center(cell(mon2)), await center(cell(addDays(mon2, 2))));
  await editor.waitFor();
  assert.deepEqual([await field('Start date').inputValue(), await field('End date').inputValue(), await editor.getByLabel('All day').isChecked()], [mon2, addDays(mon2, 2), true]);
  await os.type(field('Title'), 'Retreat');
  await save();
  await closed();
  ev = await until(() => find('Retreat'), 'retreat saved');
  assert.deepEqual([ev.date, ev.endDate, ev.allDay], [mon2, addDays(mon2, 2), true]);

  // ---------------------------------------------------------------- the editor: defaults, validation, Escape never loses text
  await press('t');
  const hourBefore = new Date().getHours();
  await press('n');
  await editor.waitFor();
  assert.equal(await field('Start date').inputValue(), today);
  const suggested = await field('Start time').inputValue();
  if (hourBefore < 23) assert.ok([hourBefore + 1, new Date().getHours() + 1].includes(Number(suggested.slice(0, 2))) && suggested.endsWith(':00'), `next full hour, got ${suggested}`);
  await os.type(field('Title'), 'Half written');
  await press('Escape');
  await page.getByRole('heading', { name: 'Discard changes?' }).waitFor();
  await press('Escape'); // keep editing
  assert.equal(await field('Title').inputValue(), 'Half written');
  await field('End date').fill(addDays(today, -1));
  await expectText(editor.locator('.cal-error'), 'before the start date');
  assert.ok(await editor.getByRole('button', { name: 'Save', exact: true }).isDisabled());
  await editor.getByRole('button', { name: 'Cancel' }).click();
  await page.getByRole('button', { name: 'Discard' }).click();
  await closed();
  assert.equal(await find('Half written'), undefined);
  await win.getByRole('button', { name: 'New event' }).click();
  await editor.getByRole('button', { name: 'Cancel' }).click(); // nothing typed: no question
  await closed();

  // ---------------------------------------------------------------- edit: the end follows the start; colour; notes
  await win.locator(`[data-mini="${today}"]`).waitFor();
  await press('ArrowRight');
  await press('ArrowRight');
  await chip('Planning session').click();
  await editor.getByRole('heading', { name: 'Edit event' }).waitFor();
  assert.equal(await field('Location').inputValue(), 'Library');
  await field('Start time').fill('');
  await field('Start time').pressSequentially('14:00', { delay: 50 });
  await field('Start time').press('Tab');
  assert.equal(await field('End time').inputValue(), '15:00');
  await editor.getByRole('radio', { name: 'Colour: Berry' }).click();
  await save();
  await closed();
  await until(async () => (await find('Planning session')).start === '14:00', 'time saved');
  ev = await find('Planning session');
  assert.deepEqual([ev.start, ev.end, ev.color], ['14:00', '15:00', '#e07a9d']);

  // ---------------------------------------------------------------- delete with Undo
  const id = ev.id;
  await chip('Planning session').click();
  await editor.getByRole('button', { name: 'Delete', exact: true }).click();
  await closed();
  await until(async () => !(await find('Planning session')), 'deleted');
  await toast('Deleted “Planning session”').getByRole('button', { name: 'Undo' }).click();
  await until(async () => (await find('Planning session'))?.id === id, 'restored');
  await chip('Planning session').waitFor();

  // ---------------------------------------------------------------- duplicate (context menu), Delete key, Ctrl+Z
  await chip('Planning session').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Duplicate' }).click();
  await editor.getByRole('heading', { name: 'Edit event' }).waitFor();
  await field('Title').fill('Planning copy');
  await field('Start date').fill(WED);
  assert.equal(await field('End date').inputValue(), WED);
  await save();
  await closed();
  await until(async () => (await find('Planning copy'))?.date === WED, 'copy saved');
  assert.equal((await events()).length, 3);
  await chip('Planning copy').focus();
  await press('Delete');
  await until(async () => !(await find('Planning copy')), 'deleted by key');
  await press('Control+z');
  await until(() => find('Planning copy'), 'undone by Ctrl+Z');
  await chip('Planning copy').focus();
  await press('Delete');
  await until(async () => !(await find('Planning copy')), 'deleted again');

  // ---------------------------------------------------------------- drag to move in month view
  await drag(await center(chip('Planning session')), await center(cell(THU)));
  await until(async () => (await find('Planning session')).date === THU, 'moved by drag');
  assert.equal((await find('Planning session')).start, '14:00');
  await toast('Moved “Planning session”').getByRole('button', { name: 'Undo' }).click();
  await until(async () => (await find('Planning session')).date === TUE, 'move undone');
  await drag(await center(chip('Planning session')), await center(cell(THU)));
  await until(async () => (await find('Planning session')).date === THU, 'moved again');
  // Grabbed by its middle day, dropped one week below: the whole bar moves by a week.
  await drag(await center(chip('Retreat')), await center(cell(addDays(mon2, 8))));
  await until(async () => (await find('Retreat')).date === addDays(mon2, 7) && (await find('Retreat')).endDate === addDays(mon2, 9), 'bar moved a week');

  // ---------------------------------------------------------------- tasks and birthdays in the grid
  await cell(D(15)).waitFor();
  const invoice = (await os.api('GET', '/api/db/tasks')).data.find((t) => t.title === 'Send invoice');
  const taskRing = async () => (await os.api('GET', '/api/reminders')).data.find((r) => r.id === `task:${invoice.id}`);
  await os.api('PUT', `/api/reminders/task:${invoice.id}`, { app: 'tasks', at: new Date(`${D(15)}T09:00`).getTime(), title: 'Send invoice' });
  await win.getByRole('checkbox', { name: 'Mark done: Send invoice' }).click();
  await until(async () => (await os.api('GET', '/api/db/tasks')).data.find((t) => t.title === 'Send invoice').done, 'ticked');
  await until(async () => !(await taskRing()), 'a finished task no longer rings');
  await win.locator('.cal-chip.task.done', { hasText: 'Send invoice' }).waitFor();
  await win.getByRole('checkbox', { name: 'Mark not done: Send invoice' }).click();
  await until(async () => !(await os.api('GET', '/api/db/tasks')).data.find((t) => t.title === 'Send invoice').done, 'unticked');
  await expectText(chip('Grace Hopper'), `(${Number(D(20).slice(0, 4)) - 1906})`);
  await drag(await center(chip('Send invoice')), await center(cell(D(16))));
  await until(async () => (await os.api('GET', '/api/db/tasks')).data.find((t) => t.title === 'Send invoice').due === D(16), 'task moved');
  await until(async () => (await taskRing())?.at === new Date(`${D(16)}T09:00`).getTime(), 'its reminder moved with it');
  await win.locator('.cal-show').getByLabel('Due tasks').click();
  await until(async () => (await chip('Send invoice').count()) === 0, 'tasks hidden');
  await win.locator('.cal-show').getByLabel('Due tasks').click();
  await win.locator('.cal-show').getByLabel('Birthdays').click();
  await until(async () => (await chip('Grace Hopper').count()) === 0, 'birthdays hidden');
  await win.locator('.cal-show').getByLabel('Birthdays').click();
  await chip('Grace Hopper').waitFor();

  // ---------------------------------------------------------------- "+N more" and the day popover
  for (const [i, title] of ['One', 'Two', 'Three', 'Four', 'Five'].entries()) {
    await os.api('POST', '/api/db/events', { title: `Busy ${title}`, date: D(5), endDate: D(5), start: `${String(9 + i).padStart(2, '0')}:00`, end: `${String(10 + i).padStart(2, '0')}:00`, allDay: false, location: '', notes: '', color: '', repeat: null, remind: null });
  }
  await win.getByRole('button', { name: /more on/ }).first().click(); // live: events made elsewhere appear
  const popover = win.locator('.cal-popover');
  await popover.locator('.cal-chip', { hasText: 'Busy Five' }).waitFor();
  assert.equal(await popover.locator('.cal-chip').count(), 5);
  await popover.locator('.cal-chip', { hasText: 'Busy Five' }).click();
  await editor.getByRole('heading', { name: 'Edit event' }).waitFor();
  await press('Escape');
  await closed();
  await os.shot('calendar-month-dark');

  // ---------------------------------------------------------------- week view: drag slots, move, resize, overlap
  await win.locator(`[data-mini="${TUE}"]`).click();
  await press('w');
  const col = (date) => win.locator(`.cal-tg-col[data-date="${date}"]`);
  await col(TUE).waitFor();
  const spot = async (date, hour) => { const b = await col(date).boundingBox(); return { x: b.x + b.width / 2, y: b.y + hour * 48 }; };
  const block = (title) => win.locator('.cal-block', { hasText: title });
  await drag(await spot(TUE, 9), await spot(TUE, 10.4));
  await editor.waitFor();
  assert.deepEqual([await field('Start date').inputValue(), await field('Start time').inputValue(), await field('End time').inputValue()], [TUE, '09:00', '10:30']);
  await os.type(field('Title'), 'Workshop');
  await field('Title').press('Enter');
  await closed();
  await block('Workshop').waitFor();
  await page.mouse.click(...Object.values(await spot(MON, 12.2))); // a click makes an hour
  await editor.waitFor();
  assert.deepEqual([await field('Start date').inputValue(), await field('Start time').inputValue(), await field('End time').inputValue()], [MON, '12:00', '13:00']);
  await editor.getByRole('button', { name: 'Cancel' }).click();
  await closed();
  const grab = await center(block('Workshop'));
  const workshopTop = (await block('Workshop').boundingBox()).y;
  const to = await spot(WED, 11);
  await drag(grab, { x: to.x, y: to.y + (grab.y - workshopTop) });
  await until(async () => (await find('Workshop')).date === WED, 'moved across days');
  ev = await find('Workshop');
  assert.deepEqual([ev.start, ev.end], ['11:00', '12:30']);
  let handle = await block('Workshop').locator('.cal-resize.bottom').boundingBox();
  await drag({ x: handle.x + handle.width / 2, y: handle.y + 3 }, await spot(WED, 14));
  await until(async () => (await find('Workshop')).end === '14:00', 'resized at the bottom');
  handle = await block('Workshop').locator('.cal-resize.top').boundingBox();
  await drag({ x: handle.x + handle.width / 2, y: handle.y + 3 }, await spot(WED, 10.5));
  await until(async () => (await find('Workshop')).start === '10:30', 'resized at the top');
  assert.equal((await find('Workshop')).end, '14:00');
  await os.api('POST', '/api/db/events', { title: 'Clash', date: WED, endDate: WED, start: '11:00', end: '12:00', allDay: false, location: 'Hall', notes: '', color: '#6cbfdc', repeat: null, remind: null });
  await block('Clash').waitFor();
  const [a, b] = [await block('Workshop').boundingBox(), await block('Clash').boundingBox()];
  assert.ok(a.x + a.width <= b.x + 1 || b.x + b.width <= a.x + 1, 'overlapping events stand side by side');
  const allDayCell = win.locator(`.cal-tg-strip .cal-cell[data-date="${MON}"]`);
  await allDayCell.click({ position: { x: 8, y: 2 } });
  await editor.waitFor();
  assert.deepEqual([await field('Start date').inputValue(), await editor.getByLabel('All day').isChecked()], [MON, true]);
  await editor.getByRole('button', { name: 'Cancel' }).click();
  await closed();
  await col(MON).click({ button: 'right', position: { x: 10, y: 15 * 48 + 2 } });
  await page.getByRole('menuitem', { name: 'New event at 15:00' }).click();
  assert.equal(await field('Start time').inputValue(), '15:00');
  await editor.getByRole('button', { name: 'Cancel' }).click();
  await closed();
  await os.shot('calendar-week-dark');

  // ---------------------------------------------------------------- day view and the now line
  await press('d');
  await expectText(win.locator('.cal-title'), String(Number(TUE.slice(8))));
  await press('t');
  await win.locator('.cal-now').waitFor();
  await expectText(win.locator('.cal-title'), String(Number(today.slice(8))));
  await win.getByRole('button', { name: 'Next day (→)' }).click();
  assert.equal(await win.locator('.cal-now').count(), 0);
    await press('m');
  await press('t');
  await press('ArrowRight');
  await press('ArrowRight');
  await cell(WED).locator('.cal-daynum').click(); // a day number opens that day
  await block('Clash').waitFor();
  await os.shot('calendar-day-dark');

  // ---------------------------------------------------------------- agenda, tasks there, overdue
  await press('a');
  await win.locator('.cal-agenda').waitFor();
  await expectText(win.locator('.cal-agenda'), 'Workshop');
  await expectText(win.locator('.cal-agenda'), 'Retreat');
  await press('t');
  await win.locator('.cal-agenda .cal-row', { hasText: 'Water the ferns' }).waitFor();
  await win.getByRole('checkbox', { name: 'Mark done: Water the ferns' }).click();
  await until(async () => (await os.api('GET', '/api/db/tasks')).data.filter((t) => t.title === 'Water the ferns').length === 2, 'the repeating task leaves its next one');
  const ferns = (await os.api('GET', '/api/db/tasks')).data.filter((t) => t.title === 'Water the ferns');
  assert.deepEqual(ferns.map((t) => [t.done, t.due]).sort(), [[false, addDays(today, 7)], [true, today]]);
  await win.getByRole('button', { name: 'Show 8 more weeks' }).click();
  await win.getByRole('button', { name: 'Show 8 more weeks' }).click();
  await expectText(win.locator('.cal-agenda'), 'Grace Hopper');
  await os.shot('calendar-agenda-dark');

  // ---------------------------------------------------------------- search
  await press('/');
  await page.keyboard.type('retre', { delay: 60 });
  await expectText(win.locator('.cal-results'), 'Retreat');
  await win.locator('.cal-results .cal-row', { hasText: 'Retreat' }).click();
  await editor.getByRole('heading', { name: 'Edit event' }).waitFor();
  assert.equal(await field('Start date').inputValue(), addDays(mon2, 7));
  await press('Escape');
  await closed();
  await win.getByLabel('Search events').fill('hall'); // places are searched too
  await expectText(win.locator('.cal-results'), 'Clash');
  await win.getByLabel('Search events').fill('zzz');
  await expectText(win.locator('.cal-main'), 'No events match');
  await win.getByLabel('Search events').press('Escape'); // clears
  assert.equal(await win.getByLabel('Search events').inputValue(), '');
  await press('Escape'); // and gives the keys back

  // ---------------------------------------------------------------- quick add
  await press('m');
  await press('q');
  await page.keyboard.type(`Lunch with Sam ${Number(D(22).slice(8))} ${monthShort} 13:00 @ Cafe Roma`, { delay: 40 });
  await expectText(win.locator('.cal-quick-preview'), 'Lunch with Sam');
  await expectText(win.locator('.cal-quick-preview'), '13:00 – 14:00');
  await press('Enter');
  ev = await until(() => find('Lunch with Sam'), 'quick add saved');
  assert.deepEqual([ev.date, ev.start, ev.end, ev.location], [D(22), '13:00', '14:00', 'Cafe Roma']);
  await chip('Lunch with Sam').waitFor();
  assert.equal(await win.getByLabel('Quick add').inputValue(), '');
  await toast('Added “Lunch with Sam”').getByRole('button', { name: 'Undo' }).click();
  await until(async () => !(await find('Lunch with Sam')), 'quick add undone');
  await win.getByLabel('Quick add').fill('Coffee with Ana fri 10:30');
  await win.getByRole('button', { name: 'Add', exact: true }).click();
  ev = await until(() => find('Coffee with Ana'), 'friday saved');
  assert.equal(weekdayOf(ev.date), 5);
  assert.ok(ev.date >= today && ev.date <= addDays(today, 7));

  // ---------------------------------------------------------------- repeating events: one, following, all
  await win.locator(`[data-mini="${today}"]`).waitFor();
  await press('t');
  await press('ArrowRight');
  await press('ArrowRight');
  await clickFree(D(2));
  await field('Title').fill('Choir');
  await field('Repeat').selectOption('weekly');
  await field('Reminder').selectOption('60');
  await save();
  await closed();
  const choir = async () => (await events()).filter((e) => e.title.startsWith('Choir')).sort((x, y) => x.date.localeCompare(y.date));
  await until(async () => (await choir()).length === 1, 'series saved');
  await until(async () => (await chip('Choir').count()) >= 4, 'shows every week');
  const occurrence = (date) => win.locator(`.cal-chip[data-key$="@${date}"]`, { hasText: 'Choir' });
  await occurrence(D(9)).click();
  await field('Title').fill('Choir (guest)');
  await save();
  await page.getByRole('button', { name: /Only this one/ }).click();
  await closed();
  await until(async () => (await choir()).length === 2, 'one split off');
  let [series, single] = await choir();
  assert.deepEqual([series.skip, single.title, single.date, single.repeat], [[D(9)], 'Choir (guest)', D(9), null]);
  await occurrence(D(16)).click();
  await field('Start time').fill('18:00');
  await field('Start time').press('Tab');
  await save();
  await page.getByRole('button', { name: 'This and all later ones' }).click();
  await closed();
  await until(async () => (await choir()).length === 3, 'series split');
  let parts = await choir();
  assert.equal(parts[0].until, D(15));
  assert.deepEqual([parts[2].date, parts[2].start, parts[2].repeat], [D(16), '18:00', 'weekly']);
  await occurrence(D(23)).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await page.getByRole('button', { name: /Only this one/ }).click();
  await until(async () => (await occurrence(D(23)).count()) === 0, 'one date gone');
  await occurrence(D(16)).waitFor();
  await drag(await center(occurrence(D(16))), await center(cell(D(18))));
  await page.getByRole('button', { name: 'Every one' }).click();
  await until(async () => (await choir()).some((e) => e.date === D(18) && e.repeat === 'weekly'), 'whole series moved');
  assert.equal(await occurrence(D(25)).count(), 0, 'the deleted date moved with its series');
  await occurrence(D(32)).click();
  await editor.getByRole('button', { name: 'Delete', exact: true }).click();
  await page.getByRole('button', { name: 'Every one' }).click();
  await closed();
  await until(async () => (await choir()).length === 2, 'series deleted');

  // weekdays toggles and "until"
  await clickFree(D(3));
  await field('Title').fill('Physio');
  await field('Repeat').selectOption('weekly');
  const second = addDays(D(3), 2);
  await editor.getByRole('button', { name: `Repeat on ${new Date(`${second}T12:00`).toLocaleDateString('en-US', { weekday: 'long' })}` }).click();
  await field('Repeat ends').selectOption('on');
  await field('Repeat until').fill(D(12));
  await save();
  await closed();
  await until(async () => (await win.locator('.cal-chip', { hasText: 'Physio' }).count()) === 4, 'two weekdays until a date');

  // ---------------------------------------------------------------- reminders are held by the server
  const reminders = async () => (await os.api('GET', '/api/reminders')).data;
  const retreat = await find('Retreat');
  assert.ok(!(await reminders()).some((r) => r.args?.id === retreat.id), 'all-day events have no reminder by default');
  const planning = await find('Planning session');
  await until(async () => (await reminders()).some((r) => r.id === `cal-${planning.id}` && r.at === new Date(`${THU}T13:50`).getTime()), 'reminder set 10 minutes before');
  // One that rings for real.
  const soonAt = new Date(Math.ceil((Date.now() + 8000) / 60_000) * 60_000);
  await press('t');
  await press('n');
  await field('Title').fill('Kettle');
  await field('Start date').fill(toISO(soonAt));
  await field('Start time').fill(`${String(soonAt.getHours()).padStart(2, '0')}:${String(soonAt.getMinutes()).padStart(2, '0')}`);
  await field('Start time').press('Tab');
  await field('Reminder').selectOption('0');
  await save();
  await closed();
  await until(async () => (await reminders()).some((r) => r.title === 'Kettle' && r.at === soonAt.getTime()), 'kettle reminder set');
  const bell = page.locator('.toast', { hasText: 'Kettle' }).filter({ has: page.getByRole('button', { name: 'Open' }) });
  await bell.waitFor({ timeout: 80_000 });
  await bell.getByRole('button', { name: 'Open' }).click();
  await editor.getByRole('heading', { name: 'Edit event' }).waitFor();
  assert.equal(await field('Title').inputValue(), 'Kettle');

  // ---------------------------------------------------------------- Roots links
  await editor.getByRole('button', { name: '+ Link' }).click();
  await page.getByLabel('Search items to link').fill('invoice');
  await page.locator('.file-picker .list-item', { hasText: 'Send invoice' }).click();
  await editor.locator('.root-chip', { hasText: 'Send invoice' }).waitFor();
  await editor.getByRole('button', { name: 'Unlink Send invoice' }).click();
  await until(async () => (await editor.locator('.root-chip').count()) === 0, 'unlinked');
  await press('Escape');
  await closed();

  // ---------------------------------------------------------------- arguments: {date} and {id}
  await os.open('calendar', { date: D(27) });
  await cell(D(27)).locator('xpath=self::*[contains(@class,"selected")]').waitFor();
  await os.open('calendar', { id: planning.id, collection: 'events' });
  await editor.getByRole('heading', { name: 'Edit event' }).waitFor();
  assert.equal(await field('Title').inputValue(), 'Planning session');
  await press('Escape');
  await closed();

  // ---------------------------------------------------------------- export to Files and download
  const count = (await events()).length;
  await win.getByRole('button', { name: 'Calendar options' }).click();
  await page.getByRole('menuitem', { name: 'Export to Files…' }).click();
  await page.locator('.modal').getByRole('button', { name: 'Save', exact: true }).click();
  await toast(`Exported ${count} events to /Documents/calendar.ics`).waitFor();
  const written = await page.evaluate(async () => (await fetch('/api/fs/raw?path=%2FDocuments%2Fcalendar.ics')).text());
  assert.ok(written.includes('SUMMARY:Planning session') && written.includes('RRULE:FREQ=WEEKLY') && written.startsWith('BEGIN:VCALENDAR'));
  await win.getByRole('button', { name: 'Calendar options' }).click();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('menuitem', { name: 'Download .ics' }).click()]);
  assert.equal(download.suggestedFilename(), 'understory-calendar.ics');
  assert.equal(parseICS(await readFile(await download.path(), 'utf8')).events.length, count);

  // ---------------------------------------------------------------- import: from Files, from this computer
  const team = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'BEGIN:VEVENT', 'UID:team-1@example.org', 'SUMMARY:Imported picnic', `DTSTART:${D(13).replaceAll('-', '')}T120000`, `DTEND:${D(13).replaceAll('-', '')}T140000`, 'LOCATION:Meadow', 'END:VEVENT', 'END:VCALENDAR', ''].join('\r\n');
  await page.evaluate(async (text) => { await fetch('/api/fs/write?path=%2FDocuments%2Fteam.ics&overwrite=1', { method: 'PUT', headers: { 'X-Understory': '1' }, body: text }); }, team);
  await page.evaluate(async () => { await (await import('/core/apps.js')).apps.openPath('/Documents/team.ics'); }); // what Files does on double click
  await page.getByRole('button', { name: 'Import 1 event' }).click();
  await until(async () => (await find('Imported picnic'))?.location === 'Meadow', 'imported from Files');
  await chip('Imported picnic').waitFor();
  await win.getByRole('button', { name: 'Calendar options' }).click();
  await page.getByRole('menuitem', { name: 'Import from Files…' }).click();
  await page.locator('.modal .list-item', { hasText: 'team.ics' }).click();
  await page.locator('.modal').getByRole('button', { name: 'Open', exact: true }).click();
  await page.getByText('already in your calendar').waitFor(); // no duplicates
  await page.locator('.modal').getByRole('button', { name: 'OK' }).click();
  await win.getByRole('button', { name: 'Calendar options' }).click();
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('menuitem', { name: 'Import from this computer…' }).click()]);
  await chooser.setFiles({ name: 'desk.ics', mimeType: 'text/calendar', buffer: Buffer.from(team.replace('team-1', 'desk-1').replace('Imported picnic', 'Desk picnic')) });
  await page.getByRole('button', { name: 'Import 1 event' }).click();
  await until(() => find('Desk picnic'), 'imported from the computer');

  // ---------------------------------------------------------------- options: week start, week numbers, keys
  await win.getByRole('button', { name: 'Calendar options' }).click();
  await page.getByRole('menuitem', { name: 'Week starts on Monday' }).click();
  await until(async () => (await win.locator('.cal-weekdays div').first().innerText()).toLowerCase() === 'mon', 'Monday first');
  await win.getByRole('button', { name: 'Calendar options' }).click();
  await page.getByRole('menuitem', { name: 'Show week numbers' }).click();
  await win.locator('.cal-weeknum').first().waitFor();
  await win.getByRole('button', { name: 'Calendar options' }).click();
  await page.getByRole('menuitem', { name: 'Keyboard shortcuts' }).click();
  await page.getByRole('heading', { name: 'Calendar keys' }).waitFor();
  await press('Escape');

  // ---------------------------------------------------------------- reload: view kept, unsaved event comes back
  await press('w');
  await press('n');
  await os.type(field('Title'), 'Survives reload');
  await sleep(900);
  await page.reload();
  await editor.waitFor();
  assert.equal(await field('Title').inputValue(), 'Survives reload');
  await win.locator('.cal-tg').waitFor();
  await save();
  await closed();
  await until(() => find('Survives reload'), 'restored draft saved');
  await page.reload();
  await win.locator('.cal-tg').waitFor();
  assert.equal(await win.locator('.cal-editor').count(), 0);

  // ---------------------------------------------------------------- light theme and a narrow window
  await os.api('PATCH', '/api/settings', { theme: 'light' });
  await page.reload();
  await win.locator('.cal-tg').waitFor();
  await os.shot('calendar-week-light');
  await win.getByRole('tab', { name: 'Month' }).click();
  await win.getByRole('button', { name: 'Today', exact: true }).click();
  await press('ArrowRight');
  await press('ArrowRight');
  await chip('Planning session').waitFor();
  await os.shot('calendar-month-light');
  await win.getByRole('tab', { name: 'Day' }).click();
  await win.locator(`[data-mini="${WED}"]`).click();
  await os.shot('calendar-day-light');
  await win.getByRole('tab', { name: 'Agenda' }).click();
  await os.shot('calendar-agenda-light');
  await chip('Workshop').count();
  await win.locator('.cal-agenda .cal-row', { hasText: 'Workshop' }).click();
  await editor.waitFor();
  await os.shot('calendar-editor-light');
  await press('Escape');
  await closed();

  const edge = await win.locator('.resize.r-e').boundingBox();
  const frame = await win.boundingBox();
  await drag({ x: edge.x + edge.width / 2, y: edge.y + edge.height / 2 }, { x: frame.x + 520, y: edge.y + edge.height / 2 });
  assert.ok((await win.boundingBox()).width <= 540);
  await win.getByRole('tab', { name: 'Month' }).click();
  await os.shot('calendar-narrow-month');
  await win.getByRole('button', { name: 'Mini calendar and filters' }).click();
  await win.locator('.cal-mini').waitFor();
  await os.shot('calendar-narrow-drawer');
  await win.locator(`[data-mini="${WED}"]`).click();
  await win.getByRole('tab', { name: 'Week' }).click();
  await os.shot('calendar-narrow-week');
  await win.getByRole('button', { name: 'New event' }).click();
  await os.shot('calendar-narrow-editor');
  await editor.getByRole('button', { name: 'Cancel' }).click();
});

// ---------------------------------------------------------------- the smaller things, on a fresh account
await withOS(async (os) => {
  const { page } = os;
  await os.register('lin');
  const win = await os.open('calendar');
  const editor = win.locator('.cal-editor');
  const events = async () => (await os.api('GET', '/api/db/events')).data;
  const find = async (title) => (await events()).find((e) => e.title === title);
  const cell = (date) => win.locator(`.cal-month .cal-cell[data-date="${date}"]`);
  const chip = (title) => win.locator('.cal-chip', { hasText: title });
  const field = (name) => editor.getByLabel(name, { exact: true });
  const press = (k) => page.keyboard.press(k);
  const center = async (locator) => { const b = await locator.boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
  const closed = () => editor.waitFor({ state: 'detached' });
  const save = async () => { await editor.getByRole('button', { name: 'Save', exact: true }).click(); await closed(); };
  const option = async (name) => { await win.getByRole('button', { name: 'Calendar options' }).click(); await page.getByRole('menuitem', { name }).click(); };
  await win.locator('.cal-month').waitFor();
  await press('ArrowRight');
  await press('ArrowRight');

  // A double click on a day leaves the editor open.
  const box = await cell(TUE).boundingBox();
  await page.mouse.dblclick(box.x + 12, box.y + box.height - 6);
  await sleep(700);
  assert.equal(await editor.count(), 1);
  // Times can be typed loosely; the all-day switch works both ways.
  await field('Title').fill('Errand');
  await field('Start time').fill('2pm');
  await field('Start time').press('Tab');
  assert.deepEqual([await field('Start time').inputValue(), await field('End time').inputValue()], ['14:00', '15:00']);
  await field('End time').fill('330pm');
  await field('End time').press('Tab');
  await save();
  assert.deepEqual([(await find('Errand')).start, (await find('Errand')).end], ['14:00', '15:30']);
  await chip('Errand').click();
  await editor.getByLabel('All day').check();
  await save();
  await until(async () => (await find('Errand')).allDay === true, 'all day');
  await chip('Errand').click();
  await editor.getByLabel('All day').uncheck();
  assert.equal(await field('Start time').inputValue(), '09:00');
  await save();

  // Focus returns to the event, so Delete works right after looking at it.
  await chip('Errand').click();
  await press('Escape');
  await closed();
  await sleep(100);
  await press('Delete');
  await until(async () => !(await find('Errand')), 'deleted after closing');
  await press('Control+z');
  await until(() => find('Errand'), 'back');

  // Colour and single-event download from the right-click menu.
  await chip('Errand').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Violet' }).click();
  await until(async () => (await find('Errand')).color === '#ab9ae8', 'recoloured');
  await chip('Errand').click({ button: 'right' });
  const [one] = await Promise.all([page.waitForEvent('download'), page.getByRole('menuitem', { name: 'Download as .ics' }).click()]);
  assert.equal(one.suggestedFilename(), 'Errand.ics');

  // Escape cancels a drag; a drop outside the days does nothing.
  let from = await center(chip('Errand'));
  let to = await center(cell(THU));
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 6 });
  await press('Escape');
  await page.mouse.up();
  from = await center(chip('Errand'));
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 6 });
  to = await center(win.locator('.cal-title'));
  await page.mouse.move(to.x, to.y, { steps: 6 });
  await page.mouse.up();
  await sleep(300);
  assert.equal((await find('Errand')).date, TUE);

  // Daily every 2 days, monthly and yearly, from the editor.
  await press('n');
  await field('Title').fill('Meds');
  await field('Start date').fill(MON);
  await field('Repeat').selectOption('daily');
  await field('Repeat every').fill('2');
  await save();
  await until(async () => (await chip('Meds').count()) > 5, 'every other day');
  assert.equal(await cell(addDays(MON, 1)).count(), 1);
  assert.equal(await win.locator(`.cal-chip[data-key$="@${addDays(MON, 1)}"]`, { hasText: 'Meds' }).count(), 0);
  await win.locator(`.cal-chip[data-key$="@${addDays(MON, 2)}"]`, { hasText: 'Meds' }).waitFor();
  await press('n');
  await field('Title').fill('Rent');
  await field('Start date').fill(MON);
  await field('Repeat').selectOption('monthly');
  await save();
  await press('n');
  await field('Title').fill('Anniversary');
  await field('Start date').fill(WED);
  await field('Repeat').selectOption('yearly');
  await save();
  await press('ArrowRight');
  await win.locator(`.cal-chip[data-key$="@${addMonths(MON, 1)}"]`, { hasText: 'Rent' }).waitFor();
  assert.equal(await chip('Anniversary').count(), 0);
  for (let i = 0; i < 11; i++) await press('ArrowRight');
  await win.locator(`.cal-chip[data-key$="@${addMonths(WED, 12)}"]`, { hasText: 'Anniversary' }).waitFor();
  await win.getByRole('button', { name: 'Today', exact: true }).click();

  // Next up opens an event; "?" lists the keys.
  await win.locator('.cal-next-item').first().click();
  await editor.waitFor();
  await press('Escape');
  await closed();
  await press('?');
  await page.getByRole('heading', { name: 'Calendar keys' }).waitFor();
  await press('Escape');

  // The default reminder applies to new events.
  await option('New events: remind 30 min before');
  await press('n');
  assert.equal(await field('Reminder').inputValue(), '30');
  await editor.getByRole('button', { name: 'Cancel' }).click();
  await option('New events: no reminder');
  await press('n');
  assert.equal(await field('Reminder').inputValue(), '');
  await editor.getByRole('button', { name: 'Cancel' }).click();

  // Week view: drag across the all-day strip; open the week from a day's menu.
  await win.getByRole('button', { name: 'Today', exact: true }).click();
  await press('ArrowRight');
  await press('ArrowRight');
  await cell(TUE).click({ button: 'right', position: { x: 20, y: 60 } });
  await page.getByRole('menuitem', { name: 'Open week' }).click();
  const strip = (date) => win.locator(`.cal-tg-strip .cal-cell[data-date="${date}"]`);
  const a = await strip(TUE).boundingBox();
  const b = await strip(THU).boundingBox();
  await page.mouse.move(a.x + a.width / 2, a.y + a.height - 4);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height - 4, { steps: 8 });
  await page.mouse.up();
  await editor.waitFor();
  assert.deepEqual([await field('Start date').inputValue(), await field('End date').inputValue()], [TUE, THU]);
  await field('Title').fill('Fair');
  await editor.getByRole('button', { name: 'Save', exact: true }).dblclick(); // one event, not two
  await closed();
  await sleep(300);
  assert.equal((await events()).filter((e) => e.title === 'Fair').length, 1);
  await win.locator('.cal-tg-strip .cal-chip', { hasText: 'Fair' }).waitFor();

  // Enter pressed twice adds one event.
  await win.getByLabel('Quick add').fill('Twice friday 9am');
  await win.getByLabel('Quick add').press('Enter');
  await press('Enter');
  await sleep(500);
  assert.equal((await events()).filter((e) => e.title === 'Twice').length, 1);

  // The end date follows a start date typed by hand, field by field.
  await press('Escape');
  await win.getByRole('button', { name: 'New event' }).click();
  await field('Start date').click({ position: { x: 14, y: 16 } });
  await page.keyboard.type('03152027', { delay: 80 });
  assert.deepEqual([await field('Start date').inputValue(), await field('End date').inputValue()], ['2027-03-15', '2027-03-15']);
  await editor.getByRole('button', { name: 'Cancel' }).click();
  await page.getByRole('button', { name: 'Discard' }).click();
  await closed();

  // The examples the feature list gives, typed into the box.
  for (const line of ['Trip 5-8 jan', 'Gym every mon and wed 7-8am', 'Dentist tomorrow 9am for 30 min']) {
    await win.getByLabel('Quick add').fill(line);
    await win.getByLabel('Quick add').press('Enter');
    await until(async () => (await win.getByLabel('Quick add').inputValue()) === '', line);
  }
  const [trip, gym, dentist] = [await find('Trip'), await find('Gym'), await find('Dentist')];
  assert.deepEqual([trip.allDay, trip.date.slice(5), trip.endDate.slice(5)], [true, '01-05', '01-08']);
  assert.deepEqual([gym.repeat, gym.weekdays, gym.start, gym.end], ['weekly', [1, 3], '07:00', '08:00']);
  assert.deepEqual([dentist.date, dentist.start, dentist.end], [addDays(today, 1), '09:00', '09:30']);

  // "New event" from a day's menu, and search looks into notes.
  await win.getByRole('tab', { name: 'Month' }).click();
  await win.getByRole('button', { name: 'Today', exact: true }).click();
  await press('ArrowRight');
  await press('ArrowRight');
  await cell(THU).click({ button: 'right', position: { x: 20, y: 60 } });
  await page.getByRole('menuitem', { name: 'New event', exact: true }).click();
  assert.equal(await field('Start date').inputValue(), THU);
  await field('Title').fill('Quiet hour');
  await field('Notes').fill('bring the kalimba');
  await save();
  await win.getByLabel('Search events').fill('kalimba');
  await win.locator('.cal-results .cal-row', { hasText: 'Quiet hour' }).waitFor();
  await win.getByLabel('Search events').press('Escape');
  await press('Escape');

  // An .ics file dropped on the window is offered for import.
  const ics = ['BEGIN:VCALENDAR', 'BEGIN:VEVENT', 'UID:drop-1', 'SUMMARY:Dropped in', `DTSTART;VALUE=DATE:${MON.replaceAll('-', '')}`, 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
  const data = await page.evaluateHandle((text) => { const dt = new DataTransfer(); dt.items.add(new File([text], 'drop.ics', { type: 'text/calendar' })); return dt; }, ics);
  await win.locator('.cal').dispatchEvent('drop', { dataTransfer: data });
  await page.getByRole('button', { name: 'Import 1 event' }).click();
  await until(() => find('Dropped in'), 'imported by drop');
  await chip('Dropped in').waitFor();

  // Closing the window keeps a half-written event.
  await press('n');
  await os.type(field('Title'), 'Half a thought');
  await win.getByRole('button', { name: 'Close', exact: true }).click();
  await page.locator('.window[data-app="calendar"]').waitFor({ state: 'detached' });
  await os.open('calendar');
  await editor.waitFor();
  assert.equal(await field('Title').inputValue(), 'Half a thought');
  await editor.getByRole('button', { name: 'Cancel' }).click();
  await page.getByRole('button', { name: 'Discard' }).click();
  await closed();
  await win.getByRole('button', { name: 'Close', exact: true }).click();
  await page.locator('.window[data-app="calendar"]').waitFor({ state: 'detached' });
  await os.open('calendar');
  await win.locator('.cal-month').waitFor();
  await sleep(300);
  assert.equal(await editor.count(), 0, 'a discarded draft stays gone');

  // "Open" on a notification starts Calendar at that event.
  await win.getByRole('button', { name: 'Close', exact: true }).click();
  await page.locator('.window[data-app="calendar"]').waitFor({ state: 'detached' });
  const fair = await find('Fair');
  await os.api('POST', '/api/notifications', { title: 'Fair', body: 'Today', app: 'calendar', args: { id: fair.id, date: fair.date } });
  await page.locator('.toast', { hasText: 'Fair' }).getByRole('button', { name: 'Open' }).click();
  await editor.getByRole('heading', { name: 'Edit event' }).waitFor();
  assert.deepEqual([await field('Title').inputValue(), await field('Start date').inputValue()], ['Fair', TUE]);
  await press('Escape');
  await closed();

  // From the search box of the whole system (Ctrl+K).
  await win.getByRole('button', { name: 'Close', exact: true }).click();
  await page.locator('.window[data-app="calendar"]').waitFor({ state: 'detached' });
  await press('Control+k');
  await page.getByLabel('Search everything').fill('Rent');
  await page.locator('.palette-item', { hasText: 'Rent' }).first().click();
  await editor.getByRole('heading', { name: 'Edit event' }).waitFor();
  assert.equal(await field('Title').inputValue(), 'Rent');
  await press('Escape');
  await closed();

  // Double-clicking an .ics file in Files opens it here; a reload does not import it again.
  await page.evaluate(async (text) => { await fetch('/api/fs/write?path=%2FDocuments%2Fclub.ics&overwrite=1', { method: 'PUT', headers: { 'X-Understory': '1' }, body: text }); }, ics.replace('drop-1', 'club-1').replace('Dropped in', 'Club night'));
  await win.getByRole('button', { name: 'Close', exact: true }).click();
  await page.locator('.window[data-app="calendar"]').waitFor({ state: 'detached' });
  const files = await os.open('files', { path: '/Documents' });
  await files.getByText('club.ics').dblclick();
  await page.getByRole('button', { name: 'Import 1 event' }).click();
  await until(() => find('Club night'), 'imported through Files');
  await page.reload();
  await win.locator('.cal-month, .cal-tg').first().waitFor();
  await sleep(500);
  assert.equal(await page.locator('.modal').count(), 0);
});
console.log('calendar ok');
