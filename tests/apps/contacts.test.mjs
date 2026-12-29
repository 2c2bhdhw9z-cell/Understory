// Contacts, clicked through like a person would. Shots: tests/shots/contacts-*.png
import { writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { withOS, assert, until, sleep } from '../harness.mjs';
import { parseVCards, toVCards, findDuplicates, mergeContacts, nextBirthday, reminderAt, initials } from '../../public/apps/contacts/model.js';

// ---------------------------------------------------------------- vCard, birthdays and duplicates, without a browser
{
  const back = parseVCards(toVCards([{ name: 'Mary Jane Watson', email: 'mj@example.com', phone: '+1 555 0100', org: 'Daily; Bugle', birthday: '--02-29', address: '1 Elm, Town', notes: 'two\nlines', tags: ['work', 'a,b'], favorite: true, color: '#2f6f8f' }]));
  assert.deepEqual([back[0].name, back[0].org, back[0].birthday, back[0].address, back[0].notes, back[0].tags, back[0].favorite], ['Mary Jane Watson', 'Daily; Bugle', '--02-29', '1 Elm, Town', 'two\nlines', ['work', 'a,b'], true]);
  const old = parseVCards('BEGIN:VCARD\r\nVERSION:2.1\r\nN:Mustermann;Max\r\nTEL;CELL:111\r\nTEL;HOME;PREF:222\r\nBDAY:19800131\r\nNOTE;ENCODING=QUOTED-PRINTABLE:gr=C3=BC=\r\nn\r\nEND:VCARD');
  assert.deepEqual([old[0].name, old[0].phone, old[0].birthday, old[0].notes], ['Max Mustermann', '222', '1980-01-31', 'grün\nOther phone: 111']);
  assert.deepEqual(nextBirthday('1990-02-28', new Date(2026, 11, 29)), { date: '2027-02-28', days: 61, age: 37 });
  assert.equal(nextBirthday('--12-29', new Date(2026, 11, 29)).days, 0);
  assert.equal(initials('ada king lovelace'), 'AL');
  // A birthday today rings at once when 09:00 has gone, and only once; args: birthday, now, time the server holds.
  const noon = new Date(2026, 11, 29, 12);
  const nine = (y) => new Date(y, 11, 29, 9).getTime();
  assert.equal(reminderAt('1990-12-29', new Date(2026, 11, 29, 8)), nine(2026));
  assert.equal(reminderAt('1990-12-29', noon), noon.getTime());
  assert.equal(reminderAt('1990-12-29', noon, new Date(2027, 0, 5, 9).getTime()), noon.getTime()); // moved to today
  assert.equal(reminderAt('1990-12-29', noon, nine(2026)), nine(2026)); // still pending
  assert.equal(reminderAt('1990-12-29', noon, nine(2027)), nine(2027)); // already rang
  const groups = findDuplicates([{ id: '1', name: 'Ann', email: 'a@x.io', phone: '', createdAt: 1 }, { id: '2', name: 'ann ', email: '', phone: '555 123 456', createdAt: 2 }, { id: '3', name: 'Annie', email: '', phone: '(555) 123-456', createdAt: 3 }, { id: '4', name: 'Bo', createdAt: 4 }]);
  assert.equal(groups.length, 1);
  const { merged, remove } = mergeContacts(groups[0].items);
  assert.deepEqual([merged.email, merged.phone, remove.length], ['a@x.io', '555 123 456', 2]);
}

const step = (name) => console.log('  ·', name);
const pad = (n) => String(n).padStart(2, '0');
const soon = new Date(Date.now() + 3 * 86400000);

await withOS(async (os) => {
  const { page } = os;
  await os.register('bob');
  await os.logout();
  await os.register('ada');
  const win = await os.open('contacts');
  const detail = win.locator('.contacts-detail');
  const name = win.getByLabel('Name', { exact: true });
  const field = (label) => detail.getByLabel(label, { exact: true });
  const rows = () => win.locator('.contacts-row strong').allInnerTexts();
  const all = async () => (await os.api('GET', '/api/db/contacts')).data;
  const doc = async (n) => (await all()).find((c) => c.name === n);
  const reminders = async () => (await os.api('GET', '/api/reminders')).data.filter((r) => r.id.startsWith('contact-bday:'));
  const toast = (text) => page.locator('.toast', { hasText: text });
  const undo = () => page.locator('.toast').getByRole('button', { name: 'Undo' }).last().click();
  const side = (label) => win.locator('.contacts-side .side-item', { hasText: label }).click();

  step('add a contact by typing, with a slow pause');
  await win.getByText('No contacts yet').waitFor();
  await win.getByRole('button', { name: 'New contact' }).click();
  await until(() => name.evaluate((e) => e === document.activeElement), 'name focused');
  await page.keyboard.type('Grace Hop', { delay: 60 });
  await sleep(1200);
  await page.keyboard.type('per', { delay: 60 });
  await os.type(field('Email'), 'grace@navy.example');
  await os.type(field('Phone'), '555 010 200');
  await os.type(field('Company'), 'Navy');
  await field('Birthday').fill(`1906-${pad(soon.getMonth() + 1)}-${pad(soon.getDate())}`);
  await os.type(field('Add a tag'), 'work');
  await field('Add a tag').press('Enter');
  await os.type(field('Notes'), 'Wrote a compiler');
  await detail.getByRole('button', { name: 'Add to favourites' }).click();
  await until(async () => { const c = await doc('Grace Hopper'); return c && c.notes === 'Wrote a compiler' && c.favorite && c.tags[0] === 'work' && c.birthday; }, 'saved');
  await until(async () => (await reminders()).length === 1, 'yearly reminder set');
  const [r] = await reminders();
  assert.equal(r.repeat, 'yearly');
  assert.equal(new Date(r.at).getHours(), 9);
  await os.shot('contacts-main');

  step('second contact, sort, search, favourites and tags');
  await win.getByRole('button', { name: 'New contact' }).click();
  await until(() => name.evaluate((e) => e === document.activeElement && !e.value), 'fresh name focused');
  await page.keyboard.type('Bob', { delay: 60 });
  await until(async () => await doc('Bob'), 'bob saved');
  await until(async () => (await rows()).join() === 'Bob,Grace Hopper', 'sorted by first name');
  await win.getByLabel('Sort by').selectOption('org');
  await until(async () => (await rows())[0] === 'Grace Hopper', 'sorted by company');
  await win.getByLabel('Sort by').selectOption('name');
  await os.type(win.getByPlaceholder('Search contacts'), 'compil');
  await until(async () => (await rows()).join() === 'Grace Hopper', 'search by note');
  await win.getByPlaceholder('Search contacts').press('Escape');
  await side('Favourites');
  await until(async () => (await rows()).join() === 'Grace Hopper', 'favourites');
  await side('work');
  await until(async () => (await rows()).length === 1, 'tag group');
  await side('Birthdays');
  await win.getByText('in 3 days').first().waitFor();
  await os.shot('contacts-birthdays');
  await side('All contacts');

  step('delete and undo, reminder follows');
  await win.locator('.contacts-rowmain', { hasText: 'Grace' }).click();
  await detail.getByRole('button', { name: 'Delete' }).click();
  await until(async () => !(await doc('Grace Hopper')) && (await reminders()).length === 0, 'deleted with its reminder');
  await undo();
  await until(async () => (await doc('Grace Hopper')) && (await reminders()).length === 1, 'restored');
  await page.reload();
  await page.locator('.dock').waitFor();
  await win.waitFor();
  await until(async () => (await rows()).length === 2, 'both after reload');

  step('write mail to an account on this server');
  await win.locator('.contacts-rowmain', { hasText: 'Bob' }).click();
  await detail.getByRole('button', { name: 'Write mail' }).click();
  const mail = page.locator('.window[data-app="mail"]');
  await mail.locator('.mail-chips .chip', { hasText: 'bob' }).waitFor();
  await mail.getByRole('button', { name: 'Close' }).first().click();

  step('import a vCard from this computer, find duplicates and merge, undo');
  const vcf = path.join(tmpdir(), 'two.vcf');
  writeFileSync(vcf, 'BEGIN:VCARD\nVERSION:3.0\nFN:Grace Hopper\nEMAIL:hopper@yale.example\nEND:VCARD\nBEGIN:VCARD\nVERSION:3.0\nFN:Alan Turing\nBDAY:1912-06-23\nCATEGORIES:maths\nEND:VCARD\n');
  await win.getByRole('button', { name: 'Import' }).click();
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('menuitem', { name: 'vCard from this computer…' }).click();
  await (await chooser).setFiles(vcf);
  await toast('Imported 2 contacts').waitFor();
  await until(async () => (await rows()).length === 4, 'four contacts');
  await win.getByRole('button', { name: 'Find duplicates' }).click();
  await page.getByText('Same name').waitFor();
  await os.shot('contacts-duplicates');
  await page.getByRole('button', { name: 'Merge all' }).click();
  await until(async () => (await all()).length === 3, 'merged');
  assert.match((await doc('Grace Hopper')).notes, /Other email: hopper@yale\.example/);
  await undo();
  await until(async () => (await all()).length === 4, 'unmerged');

  step('export to a download and to Files, then open the .vcf from Files');
  await win.getByRole('button', { name: 'Export', exact: true }).click();
  const download = page.waitForEvent('download');
  await page.getByRole('menuitem', { name: 'Download .vcf' }).click();
  const text = readFileSync(await (await download).path(), 'utf8');
  assert.equal(parseVCards(text).length, 4);
  await page.evaluate(async () => { const { fs } = await import('/core/data.js'); await fs.write('/Documents/new.vcf', 'BEGIN:VCARD\nFN:Edsger Dijkstra\nTEL:123456\nEND:VCARD\n'); });
  await page.evaluate(async () => { const { apps } = await import('/core/apps.js'); await apps.openPath('/Documents/new.vcf'); });
  await page.locator('.modal').getByRole('button', { name: 'Import', exact: true }).click();
  await until(async () => await doc('Edsger Dijkstra'), 'imported from Files');

  step('narrow window and light theme');
  await os.api('PATCH', '/api/settings', { theme: 'light' });
  await page.reload();
  await page.locator('.dock').waitFor();
  await win.waitFor();
  await win.locator('.contacts-rowmain', { hasText: 'Grace' }).first().click();
  await os.shot('contacts-light');
  await win.evaluate((e) => { e.style.width = '520px'; });
  await win.getByRole('button', { name: 'Back to the list' }).waitFor();
  await os.shot('contacts-narrow');
}, {});
console.log('contacts ok');

await withOS(async (os) => {
  const { page } = os;
  await os.register('carol');
  await os.logout();
  await os.register('ada');
  const win = await os.open('contacts');
  const detail = win.locator('.contacts-detail');
  const name = win.getByLabel('Name', { exact: true });
  const all = async () => (await os.api('GET', '/api/db/contacts')).data;
  const doc = async (n) => (await all()).find((c) => c.name === n);
  const menu = (label) => page.getByRole('menuitem', { name: label });
  const create = async (n) => {
    await win.getByRole('button', { name: 'New contact' }).click();
    await until(() => name.evaluate((e) => e === document.activeElement && !e.value), 'name focused');
    await page.keyboard.type(n, { delay: 50 });
  };

  step('untouched new cards vanish; typing survives an immediate reload');
  await win.getByRole('button', { name: 'New contact' }).click();
  await until(async () => (await all()).length === 1, 'blank made');
  await create('Ada');
  await until(async () => (await all()).length === 1 && await doc('Ada'), 'reused the blank card');
  await win.getByRole('button', { name: 'New contact' }).click();
  await until(async () => (await all()).length === 2, 'second blank');
  await win.locator('.contacts-rowmain', { hasText: 'Ada' }).click();
  await until(async () => (await all()).length === 1, 'blank dropped');
  await create('Zed Quick');
  await page.reload();
  await page.locator('.dock').waitFor();
  await win.waitFor();
  await until(async () => await doc('Zed Quick'), 'flushed on reload');

  const count = (await all()).length;
  await win.getByRole('button', { name: 'New contact' }).click();
  await until(async () => (await all()).length === count + 1, 'blank before leaving by the sidebar');
  await win.locator('.contacts-side .side-item', { hasText: 'Birthdays' }).click();
  await until(async () => (await all()).length === count, 'blank dropped by the sidebar');
  await win.locator('.contacts-side .side-item', { hasText: 'All contacts' }).click();

  step('account field, colour, year unknown, mail outside, keys and right-click');
  await win.locator('.contacts-rowmain', { hasText: 'Zed' }).click();
  await os.type(detail.getByLabel('Account here (for Mail)'), 'carol');
  await detail.getByRole('button', { name: 'Colour 2' }).click();
  await detail.getByLabel('Birthday', { exact: true }).fill('1990-07-14');
  await detail.getByLabel('Year unknown').check();
  await until(async () => { const c = await doc('Zed Quick'); return c.birthday === '--07-14' && c.color === '#2f6f8f' && c.account === 'carol'; }, 'saved extras');
  await detail.getByRole('button', { name: 'Write mail' }).click();
  const mail = page.locator('.window[data-app="mail"]');
  await mail.locator('.mail-chips .chip', { hasText: 'carol' }).waitFor();
  await mail.getByRole('button', { name: 'Close' }).first().click();
  await win.locator('.contacts-rowmain', { hasText: 'Ada' }).click();
  await os.type(detail.getByLabel('Email'), 'ada@elsewhere.example');
  await detail.getByRole('button', { name: 'Write mail' }).click();
  await page.locator('.modal', { hasText: 'Open your computer’s mail program' }).getByRole('button', { name: 'Cancel' }).click();
  await win.locator('.contacts-rowmain', { hasText: 'Ada' }).press('ArrowDown');
  await until(async () => (await name.inputValue()) === 'Zed Quick', 'arrow moves');
  await win.locator('.contacts-rowmain', { hasText: 'Zed' }).press('Delete');
  await until(async () => (await all()).length === 1, 'Delete key');
  await page.locator('.toast').getByRole('button', { name: 'Undo' }).last().click();
  await until(async () => (await all()).length === 2, 'undone');
  await win.locator('.contacts-rowmain', { hasText: 'Zed' }).click({ button: 'right' });
  await menu('Add to favourites').click();
  await until(async () => (await doc('Zed Quick')).favorite, 'favourite from menu');

  step('single export, save to Files, import from Files');
  await win.locator('.contacts-rowmain', { hasText: 'Zed' }).click();
  await detail.getByRole('button', { name: 'Export vCard' }).click();
  await menu('Save to Files…').click();
  await page.locator('.modal').getByRole('button', { name: 'Save', exact: true }).click();
  await until(async () => (await os.api('GET', '/api/fs/stat?path=' + encodeURIComponent('/Documents/Zed Quick.vcf'))).status === 200, 'saved file');
  await detail.getByRole('button', { name: 'Delete' }).click();
  await until(async () => (await all()).length === 1, 'deleted');
  await win.getByRole('button', { name: 'Import' }).click();
  await menu('vCard from Files…').click();
  await page.locator('.modal').getByText('Zed Quick.vcf').click();
  await page.locator('.modal').getByRole('button', { name: 'Open', exact: true }).click();
  await until(async () => (await doc('Zed Quick'))?.color === '#2f6f8f', 'imported back');

  step('a birthday typed key by key');
  await win.locator('.contacts-rowmain', { hasText: 'Ada' }).click();
  await detail.getByLabel('Birthday', { exact: true }).focus();
  await page.keyboard.type('03', { delay: 150 });
  await page.keyboard.type('09', { delay: 150 });
  await page.keyboard.type('1984', { delay: 700 });
  await until(async () => (await doc('Ada')).birthday === '1984-03-09', 'typed date saved');
  await sleep(900);
  assert.equal(await detail.getByLabel('Birthday', { exact: true }).inputValue(), '1984-03-09');

  step('copy buttons and several at once');
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await win.locator('.contacts-rowmain', { hasText: 'Ada' }).click();
  await detail.getByRole('button', { name: 'Copy email' }).click();
  await until(async () => (await page.evaluate(() => navigator.clipboard.readText())) === 'ada@elsewhere.example', 'copied');
  await win.getByRole('button', { name: 'Select', exact: true }).click();
  await win.getByRole('button', { name: 'All', exact: true }).click();
  await win.getByRole('button', { name: 'Tag', exact: true }).click();
  await os.type(page.locator('.modal input'), 'friends');
  await page.locator('.modal').getByRole('button', { name: 'Add tag' }).click();
  await until(async () => (await all()).every((c) => c.tags.includes('friends')), 'tagged');
  await os.shot('contacts-select');
  await win.getByRole('button', { name: 'Delete selected' }).click();
  await until(async () => (await all()).length === 0, 'all deleted');
  await page.locator('.toast').getByRole('button', { name: 'Undo' }).last().click();
  await until(async () => (await all()).length === 2, 'all back');
  await win.locator('.contacts-side .side-item', { hasText: 'friends' }).click();
  await win.getByRole('button', { name: 'New contact' }).click();
  await until(() => name.evaluate((e) => e === document.activeElement && !e.value), 'name focused in a group');
  await until(async () => (await all()).length === 3, 'made in group');
  await win.locator('.contacts-rowmain', { hasText: 'Ada' }).click();
  await until(async () => (await all()).length === 2, 'untouched group card dropped');
  await win.locator('.contacts-side .side-item', { hasText: 'All contacts' }).click();

  step('Roots link, Ctrl+K search and unique tag view');
  const note = (await os.api('POST', '/api/db/notes', { title: 'Meeting notes', body: 'x' })).data;
  await win.locator('.contacts-rowmain', { hasText: 'Ada' }).click();
  await detail.getByRole('button', { name: '+ Link' }).click();
  await os.type(page.getByLabel('Search items to link'), 'Meeting');
  await page.locator('.modal .list-item', { hasText: 'Meeting notes' }).click();
  await detail.locator('.root-open', { hasText: 'Meeting notes' }).waitFor();
  assert.ok(note.id);
  await win.getByRole('button', { name: 'Close' }).first().click();
  await page.keyboard.press('Control+k');
  await page.keyboard.type('Zed Qu', { delay: 60 });
  await page.getByText('Contact', { exact: true }).waitFor();
  await page.keyboard.press('Enter');
  await win.waitFor();
  await until(async () => (await name.inputValue()) === 'Zed Quick', 'opened from search');
});
console.log('contacts extras ok');

