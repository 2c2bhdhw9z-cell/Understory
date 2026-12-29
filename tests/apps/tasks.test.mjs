// Tasks, clicked through like a person would. Shots: tests/shots/tasks-*.png
import { withOS, expectText, assert, until, sleep } from '../harness.mjs';
import { parseQuickAdd } from '../../public/apps/tasks/nlp.js';
import { nextOccurrence, placeAt, normalize, parseClock } from '../../public/apps/tasks/model.js';
import { readChecklist, toMarkdown } from '../../public/apps/tasks/transfer.js';

// ---------------------------------------------------------------- the parser and repeat maths, without a browser
{
  const now = new Date(2026, 11, 29, 10, 15).getTime(); // a Tuesday
  const p = (text, extra) => parseQuickAdd(text, { now, lists: ['Bills', 'Home projects'], ...extra });
  const full = p('Pay rent tomorrow 9:00 !high #home @Bills every week');
  assert.deepEqual([full.title, full.due, full.time, full.priority, full.tags, full.list, full.repeat], ['Pay rent', '2026-12-30', '09:00', 3, ['home'], 'Bills', 'weekly']);
  const cases = [
    ['Call mom friday at 5', 'Call mom', '2027-01-01', '17:00'],
    ['Review next week', 'Review', '2027-01-04', ''],
    ['Dentist in 3 days 14:30', 'Dentist', '2027-01-01', '14:30'],
    ['Ship Jan 5 9pm', 'Ship', '2027-01-05', '21:00'],
    ['Taxes 2027-04-15', 'Taxes', '2027-04-15', ''],
    ['Party 31/12', 'Party', '2026-12-31', ''],
    ['tonight at 8 movie', 'movie', '2026-12-29', '20:00'],
    ['Look at 5 options', 'Look at 5 options', '', ''],
    ['Daily standup', 'Daily standup', '', ''],
    ['Add 1/2 cup sugar', 'Add 1/2 cup sugar', '', ''],
    ['Email bob@example.com', 'Email bob@example.com', '', ''],
    ['Fix bug #123', 'Fix bug #123', '', ''],
  ];
  for (const [text, title, due, time] of cases) assert.deepEqual([p(text).title, p(text).due, p(text).time], [title, due, time], text);
  assert.equal(p('Plan @Home projects').list, 'Home projects');
  assert.equal(p('Gym every weekday 7am').weekdays, true);
  assert.equal(p('Trash every other week').every, 2);
  assert.equal(p('Read sunday paper', { ignore: ['sunday'] }).title, 'Read sunday paper');
  const rent = normalize({ id: 'a', title: 'Rent', due: '2027-01-31', repeat: 'monthly', createdAt: 1 });
  const feb = nextOccurrence(rent, '2027-01-31');
  assert.equal(feb.due, '2027-02-28');
  assert.equal(nextOccurrence(normalize({ ...feb, id: 'b' }), '2027-02-28').due, '2027-03-31');
  assert.deepEqual(['17:30', '5pm', '930', '9.15', 'noon', '12am', '', 'soon', '25:00'].map(parseClock), ['17:30', '17:00', '09:30', '09:15', '12:00', '00:00', '', null, null]);
  const md = toMarkdown([normalize({ id: 'x', title: 'Rent', due: '2027-01-01', time: '09:00', priority: 3, tags: ['home'], list: 'My bills', repeat: 'monthly', every: 2, subtasks: [{ id: 's', title: 'call', done: true }], notes: 'two\nlines' })], 'All');
  const [back] = readChecklist(md);
  assert.deepEqual([back.subtasks, back.notes], [[{ title: 'call', done: true }], 'two\nlines']);
  const again = p(back.text, { lists: [] });
  assert.deepEqual([again.title, again.due, again.time, again.priority, again.tags, again.list, again.repeat, again.every], ['Rent', '2027-01-01', '09:00', 3, ['home'], 'My bills', 'monthly', 2]);
  assert.deepEqual(readChecklist('* one\n2. two\n- [x] three\nfour').map((l) => [l.text, l.done]), [['one', false], ['two', false], ['three', true], ['four', false]]);
  assert.deepEqual(placeAt([{ id: 'a', order: 1 }, { id: 'b', order: 2 }], [{ id: 'c', order: 9 }], 1), [{ id: 'c', order: 1.5 }]);
}

const pad = (n) => String(n).padStart(2, '0');
const day = (offset) => { const d = new Date(); d.setDate(d.getDate() + offset); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const step = (name) => console.log('  ·', name);

await withOS(async (os) => {
  const { page } = os;
  await os.register('ada');
  const win = await os.open('tasks');
  const add = win.getByLabel('Add a task', { exact: true });
  const detail = win.locator('.tasks-detail');
  const row = (title) => win.locator('.tasks-row', { hasText: title });
  const card = (title) => win.locator('.tasks-card', { hasText: title });
  const all = async () => (await os.api('GET', '/api/db/tasks')).data;
  const doc = async (title) => (await all()).find((t) => t.title === title);
  const saved = (title, check, message) => until(async () => { const t = await doc(title); return t && check(t) && t; }, message || `saved ${title}`);
  const reminderOf = async (title) => { const t = await doc(title); return (await os.api('GET', '/api/reminders')).data.find((r) => r.id === 'task:' + t?.id); };
  const view = (id) => win.locator(`.tasks-side [data-view="${id}"]`).click();
  const toggleTab = (title) => win.locator(`.tasks-top [role="tab"][title="${title}"]`).click();
  const count = (id) => win.locator(`.tasks-side [data-view="${id}"] .count`);
  const menuItem = (name) => page.getByRole('menuitem', { name });
  const undo = () => page.locator('.toast').getByRole('button', { name: 'Undo' }).last().click();
  const clearToasts = async () => { for (const b of await page.locator('.toast [aria-label="Dismiss"]').all()) await b.click({ timeout: 500 }).catch(() => {}); };
  const titles = () => win.locator('.tasks-row .tasks-title').allInnerTexts();
  const append = async (field, text) => { await field.click(); await field.press('End'); await field.pressSequentially(text, { delay: 60 }); };
  const quick = async (text) => { await add.fill(text); await add.press('Enter'); await until(async () => (await add.inputValue()) === '', 'quick add cleared'); };

  step('empty state and quick add with chips');
  await win.getByText('Nothing due today').first().waitFor();
  await os.type(add, 'Pay rent tomorrow 9:00 !high #home @Bills every month');
  const chips = win.locator('.tasks-chip');
  await until(async () => (await chips.count()) === 6, 'six chips');
  const chipText = (await chips.allInnerTexts()).join(' | ');
  for (const part of ['Tomorrow', 'High priority', 'home', 'Bills', 'Monthly']) assert.match(chipText, new RegExp(part), chipText);
  await os.shot('tasks-quickadd');
  await add.press('Enter');
  const rent = await saved('Pay rent', (t) => t.due === day(1) && t.time === '09:00' && t.priority === 3 && t.list === 'Bills' && t.tags[0] === 'home' && t.repeat === 'monthly');
  assert.equal(await add.inputValue(), '');
  await until(async () => (await reminderOf('Pay rent'))?.at === new Date(`${rent.due}T09:00`).getTime(), 'reminder for rent');
  await page.locator('.toast', { hasText: 'Added “Pay rent” to Upcoming' }).waitFor();

  step('a chip can be turned back into words');
  await os.type(add, 'Read Sunday paper');
  await win.locator('.tasks-chip.k-due').first().getByRole('button').click();
  await add.press('Enter');
  await saved('Read Sunday paper', (t) => t.due === day(0)); // the Today view gives it today

  step('@ and # suggestions');
  await os.type(add, 'Buy flowers @Bi');
  await win.getByRole('option', { name: 'Bills' }).waitFor();
  await add.press('Enter');
  await add.pressSequentially('#ho', { delay: 60 });
  await win.getByRole('option', { name: 'home' }).waitFor();
  await add.press('Tab');
  assert.equal(await add.inputValue(), 'Buy flowers @Bills #home ');
  await add.press('Enter');
  await saved('Buy flowers', (t) => t.list === 'Bills' && t.tags.includes('home'));

  step('help, and Escape never loses the words');
  await win.getByRole('button', { name: 'What you can type here' }).click();
  await page.getByText('Quick add and keys').waitFor();
  await page.keyboard.press('Escape');
  await page.getByText('Quick add and keys').waitFor({ state: 'detached' });
  await os.type(add, 'half typed');
  await add.press('Escape');
  assert.equal(await add.inputValue(), 'half typed');
  await add.fill('');

  step('more tasks, smart views and live counts');
  await quick('Call mom today 23:59 #family !med');
  await quick('Water plants every day');
  await quick('Draft report yesterday !low @Work');
  await quick('Plan trip next week');
  await quick('Send invoice tomorrow');
  await saved('Send invoice', (t) => t.due === day(1));
  await expectText(count('today'), '5'); // flowers, paper, mom, plants + the overdue report
  await expectText(count('upcoming'), '3');
  await expectText(count('overdue'), '1');
  await expectText(count('all'), '8');
  await expectText(win.locator('.tasks-side .tasks-summary'), '0 of 5 done');
  await view('overdue');
  await row('Draft report').waitFor();
  assert.equal((await titles()).length, 1);
  await view('upcoming');
  for (const t of ['Pay rent', 'Send invoice', 'Plan trip']) await row(t).waitFor();
  await view('today');
  await expectText(win.locator('.tasks-group.danger-group'), 'Draft report');
  await clearToasts();
  await os.shot('tasks-today');

  step('lists: create, add into, rename, recolour, delete with undo');
  await win.getByRole('button', { name: 'New list' }).click();
  const listName = page.getByLabel('List name');
  await until(() => listName.evaluate((el) => el === document.activeElement), 'dialog focus');
  await listName.pressSequentially('Garden', { delay: 60 });
  await page.getByRole('button', { name: 'Create' }).click();
  await win.getByText('Nothing open in this list').waitFor();
  await quick('Prune roses');
  await saved('Prune roses', (t) => t.list === 'Garden' && !t.due);
  await win.locator('.tasks-side [data-view="list:Garden"]').click({ button: 'right' });
  await menuItem('Rename list…').click();
  await page.getByLabel('List name').fill('Yard');
  await page.getByRole('button', { name: 'Rename' }).click();
  await saved('Prune roses', (t) => t.list === 'Yard');
  await win.locator('.tasks-side [data-view="list:Yard"]').waitFor();
  await expectText(win.locator('.tasks-top .title'), 'Yard');
  const lists = async () => (await os.api('GET', '/api/db/tasklists')).data;
  await win.locator('.tasks-side [data-view="list:Yard"]').click({ button: 'right' });
  await menuItem('Berry').click();
  await until(async () => (await lists()).find((l) => l.name === 'Yard')?.color === '#e07a9d', 'list colour');
  await win.getByRole('button', { name: 'Options for Yard' }).click({ force: true });
  await menuItem('Delete list').click();
  await page.getByRole('button', { name: 'Delete list' }).click();
  await saved('Prune roses', (t) => t.list === '');
  await win.locator('.tasks-side [data-view="list:Yard"]').waitFor({ state: 'detached' });
  await undo();
  await saved('Prune roses', (t) => t.list === 'Yard');
  await win.locator('.tasks-side [data-view="list:Yard"]').waitFor();

  step('tag filter, rename and remove');
  await view('all');
  await win.locator('.tasks-tagbtn', { hasText: '#home' }).click();
  await until(async () => (await titles()).length === 2, 'only #home tasks');
  await win.getByTitle('Stop filtering by this tag').click();
  await until(async () => (await titles()).length === 9, 'filter off');
  await win.locator('.tasks-tagbtn', { hasText: '#family' }).click({ button: 'right' });
  await menuItem('Rename tag…').click();
  await page.getByLabel('Tag name').fill('kin');
  await page.getByRole('button', { name: 'Rename' }).click();
  await saved('Call mom', (t) => t.tags.join() === 'kin');
  await win.locator('.tasks-tagbtn', { hasText: '#kin' }).click({ button: 'right' });
  await menuItem('Remove from all tasks').click();
  await saved('Call mom', (t) => !t.tags.length);
  await undo();
  await saved('Call mom', (t) => t.tags.join() === 'kin');
  await clearToasts();

  step('detail pane: every field');
  await view('today');
  await row('Call mom').click();
  const title = detail.getByLabel('Title', { exact: true });
  await append(title, ' about Sunday');
  await sleep(5000);
  await title.pressSequentially(' lunch', { delay: 60 });
  await saved('Call mom about Sunday lunch', () => true, 'title autosaved');
  const dateBox = await detail.getByLabel('Due date').boundingBox();
  await page.mouse.click(dateBox.x + 12, dateBox.y + dateBox.height / 2); // the month part, then type like a person
  const [y, m, d] = day(2).split('-');
  await page.keyboard.type(m + d + y, { delay: 150 });
  await saved('Call mom about Sunday lunch', (t) => t.due === day(2), 'typed date saved');
  await detail.getByRole('button', { name: 'Tomorrow', exact: true }).click();
  await os.type(detail.getByLabel('Due time'), '6.30pm'); // the old time is selected, so typing replaces it
  await detail.getByLabel('Due time').press('Enter');
  await detail.getByLabel('Reminder').selectOption('60');
  await until(async () => (await reminderOf('Call mom about Sunday lunch'))?.at === new Date(`${day(1)}T17:30`).getTime(), 'reminder an hour before');
  await detail.getByRole('radio', { name: 'Low' }).click();
  await detail.getByLabel('List').selectOption('Bills');
  await os.type(detail.getByLabel('Add tag'), 'phone');
  await detail.getByLabel('Add tag').press('Enter');
  await detail.getByRole('button', { name: 'Remove tag kin' }).click();
  await detail.getByLabel('Repeat', { exact: true }).selectOption('weekly');
  await detail.getByLabel('Repeat interval').fill('2');
  await saved('Call mom about Sunday lunch', (t) => t.due === day(1) && t.time === '18:30' && t.priority === 1 && t.list === 'Bills' && t.tags.join() === 'phone' && t.repeat === 'weekly' && t.every === 2, 'all fields saved');
  await detail.getByLabel('Repeat', { exact: true }).selectOption('');
  await os.type(detail.getByLabel('Notes'), 'Ask about the garden.\nBring the photos.');
  await saved('Call mom about Sunday lunch', (t) => /Bring the photos/.test(t.notes), 'notes saved');

  step('typing and reloading at once loses nothing; "New list…" in the pane');
  await append(title, ' today');
  await page.reload();
  await expectText(title, 'Call mom about Sunday lunch today');
  await saved('Call mom about Sunday lunch today', () => true);
  await title.fill('Call mom about Sunday lunch');
  await title.press('Enter');
  await detail.getByLabel('List').selectOption({ label: 'New list…' });
  const newName = page.getByLabel('List name');
  await until(() => newName.evaluate((el) => el === document.activeElement), 'dialog focus');
  await newName.pressSequentially('Family', { delay: 60 });
  await page.getByRole('button', { name: 'Create' }).click();
  await saved('Call mom about Sunday lunch', (t) => t.list === 'Family');
  await detail.getByLabel('List').selectOption('Bills');
  await saved('Call mom about Sunday lunch', (t) => t.list === 'Bills');

  step('subtasks with progress');
  const newSub = detail.getByLabel('Add subtask');
  await os.type(newSub, 'Find the number');
  await newSub.press('Enter');
  await newSub.pressSequentially('Pick a time', { delay: 60 });
  await newSub.press('Enter');
  await newSub.pressSequentially('Buy a card', { delay: 60 });
  await newSub.press('Enter');
  await detail.getByRole('checkbox', { name: 'Complete subtask: Find the number' }).click();
  await expectText(detail.locator('.tasks-subhead'), '1/3');
  await expectText(row('Call mom'), '1/3').catch(async () => { await view('upcoming'); await expectText(row('Call mom'), '1/3'); });
  const second = detail.getByLabel('Subtask', { exact: true }).nth(1);
  await append(second, ' after six');
  await detail.getByRole('button', { name: 'Remove subtask' }).nth(2).click();
  await saved('Call mom about Sunday lunch', (t) => t.subtasks.length === 2 && t.subtasks[1].title === 'Pick a time after six' && t.subtasks[0].done);
  await undo();
  await saved('Call mom about Sunday lunch', (t) => t.subtasks.length === 3);
  await detail.locator('.tasks-sub').nth(2).click({ button: 'right', position: { x: 8, y: 8 } });
  await menuItem('Move up').click();
  await saved('Call mom about Sunday lunch', (t) => t.subtasks[1].title === 'Buy a card');
  await detail.locator('.tasks-sub').nth(1).click({ button: 'right', position: { x: 8, y: 8 } });
  await menuItem('Make it a task').click();
  await saved('Buy a card', (t) => t.list === 'Bills');
  await saved('Call mom about Sunday lunch', (t) => t.subtasks.length === 2);

  step('Roots: link a note');
  await os.api('POST', '/api/db/notes', { title: 'Birthday ideas', body: 'Candles', pinned: false, trashed: false, history: [] });
  await detail.getByRole('button', { name: '+ Link' }).click();
  await page.getByLabel('Search items to link').pressSequentially('Birth', { delay: 60 });
  await page.locator('.modal .list-item', { hasText: 'Birthday ideas' }).click();
  await detail.locator('.root-chip', { hasText: 'Birthday ideas' }).waitFor();
  await clearToasts();
  await os.shot('tasks-detail');
  await detail.getByRole('button', { name: 'Unlink Birthday ideas' }).click();
  await detail.locator('.root-chip').waitFor({ state: 'detached' });

  step('everything is still there after a reload, and the task reopens');
  await sleep(500);
  await page.reload();
  await detail.getByLabel('Title', { exact: true }).waitFor();
  await expectText(detail.getByLabel('Title', { exact: true }), 'Call mom about Sunday lunch');
  await expectText(detail.getByLabel('Notes'), 'Bring the photos.');
  assert.equal(await detail.getByLabel('Due time').inputValue(), '18:30');
  await expectText(detail.locator('.tasks-subhead'), '1/2');

  step('changes from another tab never touch the field being typed in');
  const tab = await os.newPage({ context: page.context() });
  await tab.goto(os.base);
  await tab.locator('.dock').waitFor();
  const winB = tab.locator('.window[data-app="tasks"]').last();
  await winB.locator('.tasks-main').waitFor();
  await winB.locator('.tasks-side [data-view="all"]').click();
  await winB.locator('.tasks-row', { hasText: 'Call mom about' }).click();
  await page.bringToFront();
  await title.click();
  await title.press('End');
  for (let i = 0; i < 5; i++) await title.press('ArrowLeft'); // the caret sits before "lunch"
  await title.pressSequentially('long ', { delay: 60 });
  await saved('Call mom about Sunday long lunch', () => true);
  await winB.locator('.tasks-detail').getByRole('radio', { name: 'High' }).click();
  await winB.locator('.tasks-detail').getByLabel('Notes').fill('Written in the other tab.');
  await winB.locator('.tasks-detail').getByLabel('Title', { exact: true }).fill('Renamed elsewhere');
  await saved('Renamed elsewhere', (t) => t.priority === 3 && t.notes === 'Written in the other tab.');
  await expectText(detail.getByLabel('Notes'), 'Written in the other tab.');
  await until(async () => (await detail.getByRole('radio', { name: 'High' }).getAttribute('aria-checked')) === 'true', 'priority follows');
  assert.equal(await title.inputValue(), 'Call mom about Sunday long lunch', 'the focused title is left alone');
  await title.pressSequentially('and short ', { delay: 60 });
  assert.equal(await title.inputValue(), 'Call mom about Sunday long and short lunch');
  await saved('Call mom about Sunday long and short lunch', (t) => t.priority === 3);
  await title.press('Enter');

  await view('all');
  await add.click();
  await add.pressSequentially('Typing while', { delay: 60 });
  await winB.getByLabel('Add a task', { exact: true }).fill('Made in the other tab');
  await winB.getByLabel('Add a task', { exact: true }).press('Enter');
  await row('Made in the other tab').waitFor();
  await add.pressSequentially(' things change', { delay: 60 });
  assert.equal(await add.inputValue(), 'Typing while things change');
  await add.fill('');

  step('deleted elsewhere: the pane offers to keep it');
  await row('Made in the other tab').click();
  await winB.locator('.tasks-row', { hasText: 'Made in the other tab' }).click({ button: 'right' });
  await tab.getByRole('menuitem', { name: /^Delete/ }).click();
  await detail.getByText('deleted somewhere else').waitFor();
  await detail.getByRole('button', { name: 'Keep it' }).click();
  await saved('Made in the other tab', () => true);
  await detail.getByText('deleted somewhere else').waitFor({ state: 'detached' });
  await tab.close();
  await detail.getByRole('button', { name: 'Close details (Esc)' }).click();
  await clearToasts();

  step('complete with Undo, and Done view');
  await view('today');
  await row('Buy flowers').getByRole('checkbox', { name: 'Complete: Buy flowers' }).click();
  await saved('Buy flowers', (t) => t.done && t.doneAt > 0);
  await expectText(win.locator('.tasks-group.muted-group'), 'Buy flowers');
  await expectText(win.locator('.tasks-side .tasks-summary'), '1 of');
  await undo();
  await saved('Buy flowers', (t) => !t.done);
  await row('Buy flowers').getByRole('checkbox').click();
  await view('done');
  await row('Buy flowers').waitFor();
  await row('Buy flowers').getByRole('checkbox', { name: 'Mark not done: Buy flowers' }).click();
  await saved('Buy flowers', (t) => !t.done);
  await win.locator('.tasks-row').first().focus().catch(() => {});
  await view('today');
  await row('Buy flowers').click();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Space');
  await saved('Buy flowers', (t) => t.done);
  await page.keyboard.press('Control+z');
  await saved('Buy flowers', (t) => !t.done);

  step('a repeating task leaves the next one behind');
  await row('Water plants').getByRole('checkbox').click();
  await until(async () => (await all()).filter((t) => t.title === 'Water plants').length === 2, 'next occurrence');
  const plants = (await all()).filter((t) => t.title === 'Water plants');
  assert.equal(plants.find((t) => !t.done).due, day(1));
  await undo();
  await until(async () => { const p = (await all()).filter((t) => t.title === 'Water plants'); return p.length === 1 && !p[0].done; }, 'undo removes the next one');

  step('delete with Undo, reminders follow');
  await view('upcoming');
  await row('Pay rent').click();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Delete');
  await until(async () => !(await doc('Pay rent')), 'deleted');
  await until(async () => (await os.api('GET', '/api/reminders')).data.every((r) => r.title !== 'Pay rent'), 'reminder removed');
  await undo();
  await saved('Pay rent', (t) => t.id === rent.id && t.priority === 3);
  await until(async () => !!(await reminderOf('Pay rent')), 'reminder back');
  await row('Pay rent').getByRole('checkbox').click();
  await until(async () => (await all()).filter((t) => t.title === 'Pay rent').length === 2, 'next rent');
  await until(async () => !(await os.api('GET', '/api/reminders')).data.some((r) => r.id === 'task:' + rent.id), 'no reminder once done');
  await undo();
  await until(async () => (await all()).filter((t) => t.title === 'Pay rent').length === 1, 'rent back to one');
  await row('Pay rent').click();
  await detail.getByRole('button', { name: 'Delete task' }).click();
  await detail.waitFor({ state: 'detached' });
  await undo();
  await saved('Pay rent', (t) => !t.done);
  await clearToasts();

  step('right-click menu');
  await view('all');
  await row('Plan trip').click({ button: 'right' });
  await menuItem(/^Due tomorrow/).click();
  await saved('Plan trip', (t) => t.due === day(1));
  await row('Plan trip').click({ button: 'right' });
  await menuItem(/^Medium priority/).click();
  await saved('Plan trip', (t) => t.priority === 2);
  await row('Plan trip').click({ button: 'right' });
  await menuItem('Move to list…').click();
  await menuItem('Yard').click();
  await saved('Plan trip', (t) => t.list === 'Yard');
  await row('Plan trip').click({ button: 'right' });
  await menuItem('Add tag…').click();
  await page.getByLabel('Tag name').fill('travel');
  await page.getByRole('button', { name: 'Add tag' }).click();
  await saved('Plan trip', (t) => t.tags.includes('travel'));
  await clearToasts(); // they sit over the right end of the rows
  await row('Plan trip').hover();
  await row('Plan trip').getByRole('button', { name: 'Task actions' }).click();
  await menuItem('Duplicate').click();
  await saved('Plan trip (copy)', (t) => t.tags.includes('travel'));
  await page.keyboard.press('Escape');
  await detail.getByRole('button', { name: 'Close details (Esc)' }).click().catch(() => {});
  await row('Plan trip (copy)').click({ button: 'right' });
  await menuItem(/^Delete/).click();
  await until(async () => !(await doc('Plan trip (copy)')), 'menu delete');
  await clearToasts();

  step('keyboard: N, arrows, Enter, Space, T, priorities, /');
  await view('today');
  await win.locator('.tasks-top .title').click();
  await page.keyboard.press('n');
  await until(() => add.evaluate((el) => el === document.activeElement), 'N focuses the add line');
  await page.keyboard.press('Escape');
  const order = await titles();
  await win.locator('.tasks-row').first().click();
  await page.keyboard.press('Escape');
  const focused = () => page.evaluate(() => document.activeElement?.querySelector?.('.tasks-title')?.innerText);
  await until(async () => (await focused()) === order[0], 'first row focused');
  await page.keyboard.press('ArrowDown');
  await until(async () => (await focused()) === order[1], 'arrow down');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowUp');
  await until(async () => (await focused()) === order[1], 'arrow up');
  await page.keyboard.press('Enter');
  await expectText(detail.getByLabel('Title', { exact: true }), order[1]);
  await page.keyboard.press('Escape'); // leaves the title field
  await page.keyboard.press('Escape'); // closes the pane
  await detail.waitFor({ state: 'detached' });
  await page.keyboard.press('3');
  await saved(order[1], (t) => t.priority === 3);
  await page.keyboard.press('m');
  await saved(order[1], (t) => t.due === day(1));
  await row(order[1]).waitFor({ state: 'detached' });
  await until(async () => (await focused()) === order[2], 'the next task takes its place under the keyboard');
  await page.keyboard.press('/');
  await page.keyboard.type(order[1].slice(0, 6), { delay: 60 });
  await row(order[1]).click();
  await page.keyboard.press('Escape');
  await page.keyboard.press('t');
  await saved(order[1], (t) => t.due === day(0));
  await win.getByRole('button', { name: 'Clear search' }).click();
  await clearToasts();
  await win.locator('.tasks-row').first().click();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Shift+ArrowDown');
  await page.keyboard.press('Shift+ArrowDown');
  await expectText(win.getByRole('toolbar', { name: 'Selected tasks' }), '3 selected');
  await page.keyboard.press('x');
  await expectText(win.getByRole('toolbar', { name: 'Selected tasks' }), '2 selected');
  await page.keyboard.press('Escape');
  await win.getByRole('toolbar', { name: 'Selected tasks' }).waitFor({ state: 'detached' });

  step('a tag filter gives new tasks its tag');
  await view('all');
  await win.locator('.tasks-tagbtn', { hasText: '#home' }).click();
  await os.type(add, 'Sweep the porch');
  await expectText(win.locator('.tasks-chip.auto'), 'home');
  await add.press('Enter');
  await saved('Sweep the porch', (t) => t.tags.join() === 'home');
  await row('Sweep the porch').waitFor();
  await win.getByTitle('Stop filtering by this tag').click();

  step('search looks into notes and subtasks');
  await view('today');
  const search = win.getByRole('textbox', { name: 'Search tasks' });
  await os.type(search, 'other tab');
  await row('Call mom about').waitFor();
  await search.fill('pick a time');
  await row('Call mom about').waitFor();
  await search.fill('roses');
  await row('Prune roses').waitFor();
  assert.equal((await titles()).length, 1);
  await search.fill('zebra');
  await win.getByText('No tasks match').waitFor();
  await search.press('Escape');
  assert.equal(await search.inputValue(), '');

  step('sort');
  await view('all');
  const sortBy = async (name) => { await win.getByRole('button', { name: /^Sort:/ }).click(); await menuItem(name).click(); };
  const inbox = () => win.locator('.tasks-group[aria-label="Inbox"] .tasks-title').allInnerTexts();
  await sortBy('Title');
  await until(async () => { const t = await inbox(); return t.join() === [...t].sort((a, b) => a.localeCompare(b)).join(); }, 'by title');
  await sortBy('Priority');
  await until(async () => { const ps = []; for (const t of await inbox()) ps.push((await doc(t)).priority); return ps.join() === [...ps].sort((a, b) => b - a).join(); }, 'by priority');
  await sortBy('Due date');
  await sortBy('My order');

  step('drag to reorder, onto a list and onto Today');
  const before = await inbox();
  assert.ok(before.length >= 3, before.join());
  const inboxRow = (t) => win.locator('.tasks-group[aria-label="Inbox"] .tasks-row', { hasText: t });
  await inboxRow(before[2]).dragTo(inboxRow(before[0]), { targetPosition: { x: 60, y: 4 } });
  await until(async () => (await inbox())[0] === before[2], 'dragged to the top');
  await sleep(600);
  await page.reload();
  await win.locator('.tasks-main').waitFor();
  await until(async () => (await inbox())[0] === before[2], 'order survives reload');
  await inboxRow(before[2]).dragTo(win.locator('.tasks-side [data-view="list:Yard"]'));
  await saved(before[2], (t) => t.list === 'Yard');
  const pair = (await inbox()).slice(0, 2);
  for (const t of pair) await inboxRow(t).click({ modifiers: ['Control'] });
  await inboxRow(pair[0]).dragTo(win.locator('.tasks-side [data-view="list:Work"]'));
  for (const t of pair) await saved(t, (x) => x.list === 'Work', 'both dragged');
  await page.keyboard.press('Escape');
  await row('Prune roses').dragTo(win.locator('.tasks-side [data-view="today"]'));
  await saved('Prune roses', (t) => t.due === day(0));
  await clearToasts();

  step('select several: Ctrl, Shift, checkboxes and bulk actions');
  await view('all');
  const rows = win.locator('.tasks-row');
  const nameAt = async (i) => rows.nth(i).locator('.tasks-title').innerText();
  const picked = [await nameAt(0), await nameAt(1)];
  await rows.nth(0).click({ modifiers: ['Control'] });
  await rows.nth(1).click({ modifiers: ['Control'] });
  const bulk = win.getByRole('toolbar', { name: 'Selected tasks' });
  await expectText(bulk, '2 selected');
  await bulk.getByRole('button', { name: 'Priority' }).click();
  await menuItem(/^High priority/).click();
  for (const t of picked) await saved(t, (x) => x.priority === 3);
  await bulk.getByRole('button', { name: 'Date' }).click();
  await menuItem(/^Due tomorrow/).click();
  for (const t of picked) await saved(t, (x) => x.due === day(1));
  await bulk.getByRole('button', { name: 'Tag' }).click();
  await page.getByLabel('Tag name').fill('batch');
  await page.getByRole('button', { name: 'Add tag' }).click();
  for (const t of picked) await saved(t, (x) => x.tags.includes('batch'));
  await bulk.getByRole('button', { name: 'Move' }).click();
  await menuItem('Bills').click();
  for (const t of picked) await saved(t, (x) => x.list === 'Bills');
  await bulk.getByRole('button', { name: 'Clear selection' }).click();
  await bulk.waitFor({ state: 'detached' });

  await rows.nth(0).click({ modifiers: ['Control'] });
  await rows.nth(2).click({ modifiers: ['Shift'] });
  await expectText(bulk, '3 selected');
  const three = [await nameAt(0), await nameAt(1), await nameAt(2)];
  await clearToasts();
  await os.shot('tasks-bulk');
  await bulk.getByRole('button', { name: 'Complete' }).click();
  for (const t of three) await until(async () => (await all()).some((x) => x.title === t && x.done), 'bulk complete');
  await undo();
  await until(async () => (await all()).every((x) => !x.done), 'bulk undo');

  await win.getByRole('button', { name: 'Select several tasks' }).click();
  const total = await rows.count();
  await win.getByRole('checkbox', { name: `Select ${await nameAt(0)}`, exact: true }).click();
  await win.getByRole('checkbox', { name: `Select ${await nameAt(1)}`, exact: true }).click();
  const two = [await nameAt(0), await nameAt(1)];
  await bulk.getByRole('button', { name: 'Delete' }).click();
  await until(async () => (await rows.count()) === total - 2, 'bulk delete');
  await undo();
  await until(async () => (await rows.count()) === total, 'bulk delete undone');
  for (const t of two) await saved(t, () => true);
  await rows.first().click();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+a');
  await expectText(bulk, `${total} selected`);
  await page.keyboard.press('Escape');
  await detail.getByRole('button', { name: 'Close details (Esc)' }).click().catch(() => {});
  await clearToasts();

  step('board by priority and by list, with drag and drop');
  await toggleTab('Board view');
  const column = (name) => win.locator(`.tasks-col[aria-label="${name}"]`);
  await column('No priority').waitFor();
  const moving = await column('No priority').locator('.tasks-card .tasks-title').first().innerText();
  await card(moving).first().dragTo(column('High').locator('.tasks-colhead'));
  await saved(moving, (t) => t.priority === 3);
  await column('High').locator('.tasks-card', { hasText: moving }).waitFor();
  const high = () => column('High').locator('.tasks-card .tasks-title').allInnerTexts();
  const stack = await high();
  assert.ok(stack.length >= 2, stack.join());
  const cardIn = (col, t) => column(col).locator('.tasks-card', { hasText: t });
  await cardIn('High', stack[1]).dragTo(cardIn('High', stack[0]), { targetPosition: { x: 40, y: 4 } });
  await until(async () => (await high())[0] === stack[1], 'card moved up in its column');
  await cardIn('High', stack[1]).click();
  await page.keyboard.press('Escape');
  await page.keyboard.press('ArrowRight'); // to the next column that has cards
  await until(async () => (await page.evaluate(() => document.activeElement?.closest('.tasks-col')?.getAttribute('aria-label'))) !== 'High', 'arrow moved across columns');
  await page.keyboard.press('ArrowLeft');
  await until(async () => (await page.evaluate(() => document.activeElement?.closest('.tasks-col')?.getAttribute('aria-label'))) === 'High', 'and back');
  await detail.getByRole('button', { name: 'Close details (Esc)' }).click().catch(() => {});
  const addHigh = column('Low').getByLabel('Add a task to Low');
  await os.type(addHigh, 'Sort the shed tomorrow');
  await addHigh.press('Enter');
  await saved('Sort the shed', (t) => t.priority === 1 && t.due === day(1));
  await toggleTab('Columns by list');
  await column('Yard').waitFor();
  await card('Sort the shed').dragTo(column('Yard').locator('.tasks-colhead'));
  await saved('Sort the shed', (t) => t.list === 'Yard');
  await column('Done').scrollIntoViewIfNeeded(); // five columns: the last one can be off to the side
  await card('Sort the shed').dragTo(column('Done').locator('.tasks-colhead'));
  await saved('Sort the shed', (t) => t.done);
  await column('Done').locator('.tasks-card', { hasText: 'Sort the shed' }).waitFor();
  // Drag back to the first column: holding near the left edge scrolls the board to it.
  const board = await win.locator('.tasks-board').boundingBox();
  const from = await column('Done').locator('.tasks-card', { hasText: 'Sort the shed' }).boundingBox();
  await page.mouse.move(from.x + 40, from.y + 15);
  await page.mouse.down();
  for (let i = 0; i < 40; i++) await page.mouse.move(board.x + 20 + (i % 2), board.y + 30);
  const inbox2 = await column('Inbox').boundingBox();
  assert.ok(inbox2.x >= board.x, 'board scrolled to the Inbox column');
  await page.mouse.move(inbox2.x + 60, inbox2.y + 60, { steps: 4 });
  await page.mouse.up();
  await saved('Sort the shed', (t) => !t.done && t.list === '');
  await card('Sort the shed').click();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Space');
  await saved('Sort the shed', (t) => t.done);
  await page.keyboard.press('Control+z');
  await saved('Sort the shed', (t) => !t.done);
  await detail.getByRole('button', { name: 'Close details (Esc)' }).click().catch(() => {});
  await toggleTab('Columns by priority');
  await column('High').waitFor();
  await clearToasts();
  await os.shot('tasks-board');
  await toggleTab('List view');

  step('clear completed');
  await view('all');
  await row('Sort the shed').getByRole('checkbox').click();
  await view('done');
  await win.getByRole('button', { name: 'Clear completed' }).click();
  await until(async () => (await all()).every((t) => !t.done), 'cleared');
  await win.getByText('Nothing completed yet').waitFor();
  await undo();
  await saved('Sort the shed', (t) => t.done);

  step('opened from search (Ctrl+K) and by id');
  await view('today');
  await detail.getByRole('button', { name: 'Close details (Esc)' }).click().catch(() => {});
  await page.keyboard.press('Control+k');
  await page.getByLabel('Search everything').pressSequentially('Prune', { delay: 60 });
  await page.locator('.palette-item', { hasText: 'Prune roses' }).click();
  await expectText(detail.getByLabel('Title', { exact: true }), 'Prune roses');
  await win.getByRole('button', { name: 'Close', exact: true }).click();
  await win.waitFor({ state: 'detached' });
  const invoice = await doc('Send invoice');
  await os.open('tasks', { id: invoice.id });
  await expectText(detail.getByLabel('Title', { exact: true }), 'Send invoice');
  await row('Send invoice').waitFor();
  await detail.getByRole('button', { name: 'Close details (Esc)' }).click();

  step('paste a list to add many, with Undo');
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await view('inbox');
  await page.evaluate(() => navigator.clipboard.writeText('- Eggs\n- Bread tomorrow\n- [x] Coffee\n'));
  await add.click();
  await page.keyboard.press('Control+v');
  await saved('Eggs', (t) => !t.done);
  await saved('Bread', (t) => t.due === day(1));
  await saved('Coffee', (t) => t.done);
  assert.equal(await add.inputValue(), '');
  await page.locator('.toast', { hasText: 'Added 3 tasks' }).waitFor();
  await undo();
  await until(async () => !(await doc('Eggs')) && !(await doc('Coffee')), 'paste undone');
  await clearToasts();

  step('save as a checklist in Files, copy, and add from a file');
  await view('all');
  await win.getByRole('button', { name: 'More: files and help' }).click();
  await menuItem('Save these tasks to Files…').click();
  await page.locator('.modal').getByRole('button', { name: 'Save' }).click();
  const fileText = (path) => page.evaluate(async (p) => (await fetch('/api/fs/raw?path=' + encodeURIComponent(p))).text(), path);
  await until(async () => /- \[ \] Send invoice/.test(await fileText('/Documents/All tasks.md')), 'checklist file');
  await win.getByRole('button', { name: 'More: files and help' }).click();
  await menuItem('Copy as a checklist').click();
  await until(async () => /# All[\s\S]*- \[ \] Send invoice/.test(await page.evaluate(() => navigator.clipboard.readText())), 'copied');
  await page.evaluate(async () => { await fetch('/api/fs/write?path=' + encodeURIComponent('/Documents/party.md'), { method: 'PUT', headers: { 'X-Understory': '1' }, body: '# Party\n- [ ] Buy balloons friday !high @Party\n    - [ ] red ones\n- [ ] Invite neighbours\n' }); });
  await win.getByRole('button', { name: 'More: files and help' }).click();
  await menuItem('Add tasks from a file…').click();
  await page.locator('.modal .list-item', { hasText: 'party.md' }).click();
  await page.locator('.modal').getByRole('button', { name: 'Open' }).click();
  await saved('Buy balloons', (t) => t.priority === 3 && t.list === 'Party' && t.subtasks[0]?.title === 'red ones');
  await saved('Invite neighbours', (t) => !t.due);
  await clearToasts();

  step('links written in notes can be clicked');
  await row('Invite neighbours').click();
  await os.type(detail.getByLabel('Notes'), 'Map: https://example.com/map.');
  await expectText(detail.locator('.tasks-links'), 'example.com/map');
  assert.equal(await detail.locator('.tasks-links a').getAttribute('href'), 'https://example.com/map');

  step('pick a date from the menu');
  await row('Invite neighbours').click({ button: 'right' });
  await menuItem('Pick a date…').click();
  const picker = page.locator('.modal').getByLabel('Date');
  await picker.fill(day(10));
  await page.getByRole('button', { name: 'Set date' }).click();
  await saved('Invite neighbours', (t) => t.due === day(10));
  await detail.getByRole('button', { name: 'Close details (Esc)' }).click();
  await clearToasts();

  step('double-click to edit, the Add button, and Duplicate in the pane');
  await view('all');
  await os.type(add, 'Label the jars');
  await win.getByRole('button', { name: 'Add', exact: true }).click();
  await row('Label the jars').dblclick();
  await until(() => title.evaluate((el) => el === document.activeElement), 'double-click edits the title');
  await title.pressSequentially(' and lids', { delay: 60 });
  await saved('Label the jars and lids', () => true);
  await detail.getByRole('button', { name: 'Duplicate task' }).click();
  await saved('Label the jars and lids (copy)', () => true);
  await detail.getByRole('button', { name: 'Close details (Esc)' }).click();
  await clearToasts();

  step('drag between sections: another list, another day');
  await row('Label the jars and lids (copy)').dragTo(win.locator('.tasks-group[aria-label="Bills"] .tasks-row').first(), { targetPosition: { x: 60, y: 4 } });
  await saved('Label the jars and lids (copy)', (t) => t.list === 'Bills');
  for (const [id, title, ahead] of [['mv1', 'Move me later', 1], ['mv2', 'Anchor day', 5]]) {
    await os.api('POST', '/api/db/tasks', { id, title, due: day(ahead), tags: ['dnd'], done: false, order: Date.now() });
  }
  await view('upcoming');
  await win.locator('.tasks-tagbtn', { hasText: '#dnd' }).click(); // just these two, so both are in sight
  await row('Move me later').dragTo(row('Anchor day'), { targetPosition: { x: 60, y: 4 } });
  await saved('Move me later', (t) => t.due === day(5), 'moved to that day');
  await undo();
  await saved('Move me later', (t) => t.due === day(1));
  await win.getByTitle('Stop filtering by this tag').click();
  await clearToasts();

  step('move overdue tasks to today');
  for (const [id, title, ago] of [['late1', 'Old chore', 1], ['late2', 'Older chore', 4]]) {
    await os.api('POST', '/api/db/tasks', { id, title, due: day(-ago), done: false, order: Date.now() });
  }
  await view('today');
  await row('Old chore').waitFor();
  await win.locator('.tasks-groupaction', { hasText: 'Move to today' }).click();
  await saved('Older chore', (t) => t.due === day(0));
  await undo();
  await saved('Older chore', (t) => t.due === day(-4));
  await view('overdue');
  await win.getByRole('button', { name: 'Move all to today' }).click();
  await saved('Old chore', (t) => t.due === day(0));
  await win.getByText('Nothing overdue').waitFor();
  await clearToasts();

  step('clearing today, and the week chart');
  await view('today');
  await win.locator('.tasks-row').first().click({ modifiers: ['Control'] });
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Space');
  await win.getByText('All done for today').waitFor();
  await expectText(win.locator('.tasks-side .tasks-summary'), 'All done today');
  await view('done');
  // Bulk completion saves one task at a time: wait until the server and the chart agree.
  await until(async () => (await win.locator('.tasks-week-total strong').innerText()) === String((await all()).filter((t) => t.done).length), 'week total matches the server');
  await clearToasts();
  await os.shot('tasks-done');

  step('a task ticked just before the window closes does not ring');
  await view('today');
  await os.type(add, 'Ring later today 23:58');
  await add.press('Enter');
  await until(async () => !!(await reminderOf('Ring later')), 'reminder set');
  await row('Ring later').getByRole('checkbox').click();
  await win.getByRole('button', { name: 'Close', exact: true }).click();
  await win.waitFor({ state: 'detached' });
  await until(async () => !(await reminderOf('Ring later')), 'reminder removed on close');
  await os.open('tasks');
  await win.locator('.tasks-main').waitFor();

  step('both themes, and a small window');
  await view('today');
  await clearToasts();
  await os.api('PATCH', '/api/settings', { theme: 'light' });
  await sleep(500); // the chosen view is saved a quarter of a second after the click
  await page.reload();
  await win.locator('.tasks-main').waitFor();
  await row('Buy flowers').click();
  await clearToasts();
  await os.shot('tasks-light-detail');
  await detail.getByRole('button', { name: 'Close details (Esc)' }).click();
  await toggleTab('Board view');
  await os.shot('tasks-light-board');
  await toggleTab('List view');
  const box = await win.boundingBox();
  const handle = await win.locator('.resize.r-e').boundingBox();
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + 500, handle.y + handle.height / 2, { steps: 8 });
  await page.mouse.up();
  await until(async () => (await win.boundingBox()).width < 540, 'small window');
  await win.locator('.tasks.tasks-narrow').waitFor();
  await quick('Small window task today !high #tiny');
  await row('Small window task').waitFor();
  await os.shot('tasks-small-light');
  await win.getByRole('button', { name: 'Views and lists' }).click();
  await os.shot('tasks-small-drawer');
  await view('all');
  await win.locator('.tasks-side').waitFor({ state: 'detached' });
  await row('Small window task').click();
  await os.shot('tasks-small-detail');
  await detail.getByRole('button', { name: 'Close details (Esc)' }).click();
  await toggleTab('Board view');
  await os.shot('tasks-small-board');
  await os.api('PATCH', '/api/settings', { theme: 'dark' });
  await page.reload();
  await win.locator('.tasks-main').waitFor();
  await toggleTab('List view');
  await clearToasts();
  await os.shot('tasks-small-dark');
});
console.log('tasks ok');
