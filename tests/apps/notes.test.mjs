import { withOS, until, expectText, assert, sleep } from '../harness.mjs';

await withOS(async (os) => {
  const { page } = os;
  await os.register('ada');
  const win = await os.open('notes');
  await win.getByRole('button', { name: 'New note' }).click();
  await os.type(win.getByLabel('Title'), 'Smoke note');
  await os.type(win.getByLabel('Note text'), '# Heading one\nSome **bold** text and #tag [[Other]].\n- [ ] first task\nsecond', 25);
  await sleep(1200);
  await os.shot('notes-smoke');
  console.log((await os.api('GET', '/api/db/notes')).data);
});
console.log('notes ok');
