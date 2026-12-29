/** One finger-only flow through each browsing app. Typing uses the keyboard; everything else is a tap. */
import { withOS, PHONE, assert, until, sleep } from '../harness.mjs';

/** Touch and hold, sent through the browser's own input pipeline. */
async function holder(page) {
  const cdp = await page.context().newCDPSession(page);
  return async (locator) => {
    await locator.scrollIntoViewIfNeeded();
    const b = await locator.boundingBox();
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: b.x + b.width / 2, y: b.y + b.height / 2 }] });
    await sleep(750);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };
}

await withOS(async (os) => {
  const { page } = os;
  await os.register('pia');
  const step = (name) => console.log('  ·', name);
  const hold = await holder(page);
  const close = (app) => page.locator(`.window[data-app="${app}"] [data-act="close"]`).tap();

  step('files: tap opens, Select picks, Trash can be undone');
  const files = await os.open('files');
  const view = files.locator('.files-view');
  const entry = (name) => view.getByRole('option', { name, exact: true });
  const inFolder = (name) => until(async () => (await files.locator('.win-title').innerText()).startsWith(name), `in ${name}`);
  await entry('Documents').tap();
  await inFolder('Documents');
  await files.getByRole('button', { name: 'New folder' }).tap();
  await files.getByLabel('New name').fill('Walks');
  await files.getByLabel('New name').press('Enter');
  await files.getByRole('button', { name: 'Select', exact: true }).tap();
  await entry('Walks').tap();
  assert.match(await files.locator('.statusbar').innerText(), /1 selected/);
  await files.getByRole('button', { name: 'Move to Trash' }).tap();
  await page.locator('.modal').getByRole('button', { name: 'Move to Trash' }).tap();
  await entry('Walks').waitFor({ state: 'detached' });
  await page.locator('.toast').last().getByRole('button', { name: 'Undo' }).tap();
  await entry('Walks').tap();
  await inFolder('Walks');
  await close('files');

  step('chat: the list, then one conversation with a way back');
  const chat = await os.open('chat');
  await chat.locator('.chat-side', { hasText: 'general' }).tap();
  assert.equal(await chat.locator('.sidebar').isVisible(), false);
  await chat.getByRole('textbox', { name: 'Message #general' }).fill('Gate is open');
  await chat.getByRole('button', { name: 'Send' }).tap();
  const said = chat.locator('.chat-msg', { hasText: 'Gate is open' });
  await hold(said.locator('.chat-text'));
  await page.getByRole('menuitem', { name: 'Delete' }).tap();
  await page.locator('.modal').getByRole('button', { name: 'Delete' }).tap();
  await chat.getByText('Message deleted').waitFor();
  await chat.getByRole('button', { name: 'Back to conversations' }).tap();
  await chat.locator('.sidebar').waitFor();
  assert.equal(await chat.locator('.chat-main').isVisible(), false);
  await close('chat');

  step('mail: list, letter and back; write, send, trash and undo');
  const mail = await os.open('mail');
  const letter = (text) => mail.locator('.mail-item', { hasText: text });
  await letter('Welcome to Understory Mail').tap();
  assert.equal(await mail.locator('.mail-list').isVisible(), false);
  await mail.getByRole('button', { name: 'Back' }).tap();
  await mail.getByRole('button', { name: 'Compose' }).tap();
  await mail.getByRole('textbox', { name: 'To' }).fill('pia');
  await mail.getByRole('option').first().tap();
  await mail.getByLabel('Subject').fill('Stakes');
  await mail.getByRole('textbox', { name: 'Message' }).fill('Order more stakes.');
  await mail.getByRole('button', { name: 'Send' }).tap();
  await hold(letter('Stakes'));
  await page.getByRole('menuitem', { name: 'Move to Trash' }).tap();
  await letter('Stakes').waitFor({ state: 'detached' });
  await page.locator('.toast').last().getByRole('button', { name: 'Undo' }).tap();
  await letter('Stakes').waitFor();
  await close('mail');

  step('contacts: list, card and back; hold to delete, undo');
  const contacts = await os.open('contacts');
  const back = contacts.getByRole('button', { name: 'Back to the list' });
  const person = contacts.locator('.contacts-rowmain', { hasText: 'Wren Ash' });
  await contacts.getByRole('button', { name: 'New contact' }).first().tap();
  await contacts.getByLabel('Name', { exact: true }).fill('Wren Ash');
  await back.tap();
  await person.tap();
  assert.equal(await contacts.locator('.contacts-list').count(), 0);
  await back.tap();
  await hold(person);
  await page.getByRole('menuitem', { name: 'Delete' }).tap();
  await person.waitFor({ state: 'detached' });
  await page.locator('.toast').last().getByRole('button', { name: 'Undo' }).tap();
  await back.tap(); // undo reopens the card
  await person.waitFor();
  await close('contacts');
}, PHONE);
console.log('phone browse ok');
