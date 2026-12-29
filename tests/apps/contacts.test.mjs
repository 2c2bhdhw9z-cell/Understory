// Contacts, clicked through like a person would. Shots: tests/shots/contacts-*.png
import { writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { withOS, assert, until, sleep } from '../harness.mjs';
import { parseVCards, toVCards, findDuplicates, mergeContacts, nextBirthday, initials } from '../../public/apps/contacts/model.js';

// ---------------------------------------------------------------- vCard, birthdays and duplicates, without a browser
{
  const back = parseVCards(toVCards([{ name: 'Mary Jane Watson', email: 'mj@example.com', phone: '+1 555 0100', org: 'Daily; Bugle', birthday: '--02-29', address: '1 Elm, Town', notes: 'two\nlines', tags: ['work', 'a,b'], favorite: true, color: '#2f6f8f' }]));
  assert.deepEqual([back[0].name, back[0].org, back[0].birthday, back[0].address, back[0].notes, back[0].tags, back[0].favorite], ['Mary Jane Watson', 'Daily; Bugle', '--02-29', '1 Elm, Town', 'two\nlines', ['work', 'a,b'], true]);
  const old = parseVCards('BEGIN:VCARD\r\nVERSION:2.1\r\nN:Mustermann;Max\r\nTEL;CELL:111\r\nTEL;HOME;PREF:222\r\nBDAY:19800131\r\nNOTE;ENCODING=QUOTED-PRINTABLE:gr=C3=BC=\r\nn\r\nEND:VCARD');
  assert.deepEqual([old[0].name, old[0].phone, old[0].birthday, old[0].notes], ['Max Mustermann', '222', '1980-01-31', 'grün\nOther phone: 111']);
  assert.deepEqual(nextBirthday('1990-02-28', new Date(2026, 11, 29)), { date: '2027-02-28', days: 61, age: 37 });
  assert.equal(nextBirthday('--12-29', new Date(2026, 11, 29)).days, 0);
  assert.equal(initials('ada king lovelace'), 'AL');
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
