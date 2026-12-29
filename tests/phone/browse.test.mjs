/** One finger-only flow through each browsing app. Typing uses the keyboard; everything else is a tap. */
import { withOS, PHONE, assert, until, sleep } from '../harness.mjs';

/** Touch and hold, and a sideways swipe, sent through the browser's own input pipeline. */
async function finger(page) {
  const cdp = await page.context().newCDPSession(page);
  const send = (type, ...points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points });
  const centre = async (locator) => {
    await locator.scrollIntoViewIfNeeded();
    const b = await locator.boundingBox();
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  };
  return {
    async hold(locator) {
      await send('touchStart', await centre(locator));
      await sleep(750);
      await send('touchEnd');
    },
    async swipeLeft(locator) {
      const { x, y } = await centre(locator);
      await send('touchStart', { x: x + 100, y });
      for (let dx = 70; dx >= -100; dx -= 30) await send('touchMove', { x: x + dx, y });
      await send('touchEnd');
    },
  };
}

await withOS(async (os) => {
  const { page } = os;
  await os.register('pia');
  const step = (name) => console.log('  ·', name);
  const { hold, swipeLeft } = await finger(page);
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

  step('gallery: tap a picture, swipe to the next, go back');
  const gallery = await os.open('gallery');
  await gallery.getByRole('button', { name: 'Add sample pictures' }).first().tap();
  await gallery.locator('.gallery-thumb').nth(1).waitFor({ timeout: 20000 });
  await gallery.locator('.gallery-thumb').first().tap();
  const name = gallery.locator('.gallery-vbar .title');
  const first = await name.innerText();
  await gallery.locator('.gallery-picture').waitFor();
  await swipeLeft(gallery.locator('.gallery-stage'));
  await until(async () => (await name.innerText()) !== first, 'the next picture');
  await gallery.getByRole('button', { name: 'More actions' }).tap();
  await page.getByRole('menuitem', { name: 'Info' }).tap();
  await gallery.getByRole('button', { name: 'Close panel' }).tap();
  await gallery.getByTitle('Back to the grid').tap();
  await gallery.locator('.gallery-thumb').first().waitFor();
  await close('gallery');

  step('music: tap a song to play, hold another to queue it');
  const music = await os.open('music');
  await music.getByRole('button', { name: 'Add sample tracks' }).tap();
  const songs = music.locator('.music-play');
  await songs.nth(3).waitFor({ timeout: 30000 });
  await songs.first().tap();
  await until(async () => (await music.locator('.app.music').getAttribute('data-state')) === 'playing', 'the song playing');
  await hold(songs.nth(1));
  await page.getByRole('menuitem', { name: 'Add to queue' }).tap();
  await music.locator('.music-side .side-item', { hasText: 'Queue' }).tap();
  await until(async () => (await songs.count()) === 5, 'the queued song');
  await music.getByRole('button', { name: 'Pause', exact: true }).tap();
  await until(async () => (await music.locator('.app.music').getAttribute('data-state')) === 'paused', 'paused');
  await close('music');
}, PHONE);
console.log('phone browse ok');
