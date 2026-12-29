// Calendar: the pure logic in Node first, then every feature clicked through in a real browser.
import assert from 'node:assert/strict';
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
assert.equal(foreign.events[1].until, '2027-01-12');
assert.deepEqual(foreign.events[1].skip, ['2027-01-11']);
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
