import { withOS, expectText, assert, until, sleep } from '../harness.mjs';
import { unzip } from '../../server/lib/zip.js';

await withOS(async (os) => {
  const ada = os.page;
  const bob = await os.newPage();
  const eve = await os.newPage();
  await os.register('ada', 'secret1', ada);
  await os.register('bob', 'secret1', bob);
  await os.register('eve', 'secret1', eve);
  const call = (p, method, url, body) => os.api(method, url, body, p);
  const a = await os.open('chat', {}, ada);
  const b = await os.open('chat', {}, bob);
  const box = (w) => w.getByRole('textbox', { name: /^Message / });
  const side = (w, name) => w.locator('.chat-side').filter({ hasText: name });
  const msg = (w, text) => w.locator('.chat-msg').filter({ hasText: text });
  const say = async (w, text) => { await box(w).fill(text); await box(w).press('Enter'); };

  // online dots, typing indicator, live delivery in the public room
  await until(async () => (await side(b, 'ada').locator('.chat-presence.on').count()) === 1, 'ada shows online');
  await os.type(box(a), 'hello from ada');
  await expectText(b.locator('.chat-typing'), 'ada is typing');
  await box(a).press('Enter');
  await expectText(b.locator('.chat-scroll'), 'hello from ada');
  assert.equal(await box(a).inputValue(), '');

  // a new room appears for everyone
  await a.getByRole('button', { name: 'New room' }).click();
  await ada.getByRole('textbox', { name: 'Room name' }).fill('garden');
  await ada.getByRole('button', { name: 'Create', exact: true }).click();
  await side(b, 'garden').waitFor();

  // direct message: unread badge and notification for bob, who is looking elsewhere
  await side(a, 'bob').click();
  await expectText(a.locator('.chat-header'), '@bob');
  await say(a, 'secret plan <img src=x onerror=alert(1)> https://example.com/x');
  await expectText(side(b, 'ada').locator('.badge'), '1');
  await expectText(bob.locator('.toasts'), 'Message from ada');
  assert.equal(await a.locator('.chat-text img').count(), 0);

  // privacy: eve cannot find, read or write the conversation
  const dm = (await call(ada, 'GET', '/api/chat')).data.rooms.find((r) => r.type === 'dm').id;
  const first = (await call(ada, 'GET', `/api/chat/rooms/${dm}/messages`)).data.messages[0].id;
  assert.ok(!(await call(eve, 'GET', '/api/chat')).data.rooms.some((r) => r.id === dm));
  for (const [method, url, body] of [
    ['GET', `/api/chat/rooms/${dm}/messages`], ['POST', `/api/chat/rooms/${dm}/messages`, { text: 'hi' }],
    ['PATCH', `/api/chat/rooms/${dm}/messages/${first}`, { text: 'x' }], ['DELETE', `/api/chat/rooms/${dm}/messages/${first}`],
    ['POST', `/api/chat/rooms/${dm}/messages/${first}/react`, { emoji: '👍' }], ['POST', `/api/chat/rooms/${dm}/typing`],
    ['POST', `/api/chat/rooms/${dm}/read`, {}], ['POST', `/api/chat/rooms/${dm}/follow`, { follow: true }], ['POST', '/api/chat/viewing', { room: dm }],
  ]) assert.equal((await call(eve, method, url, body)).status, 404, `${method} ${url}`);
  assert.deepEqual((await call(eve, 'GET', '/api/chat/search?q=secret')).data, []);
  assert.equal((await call(bob, 'PATCH', `/api/chat/rooms/${dm}/messages/${first}`, { text: 'forged' })).status, 403);
  assert.equal((await call(bob, 'DELETE', `/api/chat/rooms/${dm}/messages/${first}`)).status, 403);

  // react, reply with a quote, edit and delete
  await side(b, 'ada').click();
  await msg(b, 'secret plan').hover();
  await msg(b, 'secret plan').getByRole('button', { name: 'Add reaction' }).click();
  await b.getByRole('dialog', { name: 'Emoji' }).getByRole('button', { name: '🎉', exact: true }).click();
  await expectText(a.locator('.chat-reactions'), '🎉 1');
  await a.locator('.chat-reactions button').click();
  await expectText(b.locator('.chat-reactions'), '🎉 2');
  await msg(b, 'secret plan').hover();
  await msg(b, 'secret plan').getByRole('button', { name: 'Reply' }).click();
  await say(b, 'count me in');
  await expectText(a.locator('.chat-quote'), 'secret plan');
  await expectText(b.locator('.chat-scroll'), 'count me in');
  await box(b).press('ArrowUp');
  await until(async () => (await box(b).inputValue()) === 'count me in', 'arrow up edits the last message');
  await say(b, 'count me in, gladly');
  await expectText(a.locator('.chat-scroll'), 'gladly (edited)');
  await say(b, 'oops');
  await msg(b, 'oops').hover();
  await msg(b, 'oops').getByRole('button', { name: 'Delete' }).click();
  await bob.locator('.modal').getByRole('button', { name: 'Delete' }).click();
  await expectText(a.locator('.chat-scroll'), 'Message deleted');

  // emoji picker writes into the box; unsent text survives a reload
  await os.type(box(b), 'see you ');
  await b.locator('.chat-composer').getByRole('button', { name: 'Emoji' }).click();
  await b.getByRole('dialog', { name: 'Emoji' }).getByRole('button', { name: '🌿', exact: true }).click();
  await sleep(700);
  await bob.reload();
  await bob.locator('.dock').waitFor();
  const b2 = await os.open('chat', {}, bob);
  await until(async () => (await box(b2).inputValue()) === 'see you 🌿', 'draft kept');
  await box(b2).press('Enter');
  await expectText(a.locator('.chat-scroll'), 'see you 🌿');
  await os.shot('chat-main', ada);

  // unread counts and search
  await side(a, 'general').click();
  await say(b2, 'are you there');
  await expectText(side(a, 'bob').locator('.badge'), '1');
  await a.getByLabel('Search messages').fill('secret');
  await a.locator('.chat-hit').first().click();
  await expectText(a.locator('.chat-header'), 'bob');
  await expectText(a.locator('.chat-scroll'), 'secret plan');
  await until(async () => (await side(a, 'bob').locator('.badge').count()) === 0, 'badge cleared');

  // a message to someone with Chat closed still reaches them
  await side(b2, 'eve').click();
  await expectText(b2.locator('.chat-header'), '@eve');
  await say(b2, 'ping eve');
  await expectText(eve.locator('.toasts'), 'Message from bob');
  await eve.locator('.toast').filter({ hasText: 'Message from bob' }).getByRole('button', { name: 'Open' }).click();
  await expectText(eve.locator('.window[data-app="chat"] .chat-scroll'), 'ping eve');

  // @mention suggestions, and a mention in a room notifies someone who never joined it
  await side(a, 'garden').click();
  await expectText(a.locator('.chat-header'), '#garden');
  await os.type(box(a), 'hi @ev');
  await a.getByRole('option', { name: /eve/ }).waitFor();
  await box(a).press('Enter');
  assert.equal(await box(a).inputValue(), 'hi @eve ');
  await box(a).press('Enter');
  await expectText(eve.locator('.toasts'), 'ada mentioned you in #garden');
  await say(a, '@eve once more');
  await expectText(eve.locator('.toasts'), '@eve once more'); // being named gets through the one-per-burst limit

  // watching a conversation does not mark arriving messages as new
  await side(b2, 'garden').click();
  await expectText(b2.locator('.chat-header'), '#garden');
  await a.getByText('hi @eve').waitFor();
  await say(b2, 'live one');
  await expectText(a.locator('.chat-scroll'), 'live one');

  // Settings > Export: both sides of your direct messages, your own room messages, nothing of other people's
  const exported = async (p) => {
    const bytes = await p.evaluate(async () => Array.from(new Uint8Array(await (await fetch('/api/account/export')).arrayBuffer())));
    return String(unzip(Buffer.from(bytes)).find((e) => e.name === 'chat/messages.json').data);
  };
  const adas = await exported(ada);
  assert.ok(adas.includes('secret plan') && adas.includes('count me in, gladly') && adas.includes('hello from ada'));
  assert.ok(!adas.includes('live one'), 'room messages by others are not exported');
  assert.ok(!(await exported(eve)).includes('secret plan'), 'no direct messages of others');

  // only the maker deletes a room, and everyone else is moved out of it
  const garden = (await call(ada, 'GET', '/api/chat')).data.rooms.find((r) => r.name === 'garden').id;
  assert.equal((await call(bob, 'DELETE', `/api/chat/rooms/${garden}`)).status, 403);
  assert.equal((await call(ada, 'DELETE', '/api/chat/rooms/general')).status, 403);
  await side(a, 'garden').click({ button: 'right' });
  await ada.getByRole('menuitem', { name: 'Delete room' }).click();
  await ada.locator('.modal').getByRole('button', { name: 'Delete room' }).click();
  await expectText(b2.locator('.chat-header'), '#general');
  await until(async () => (await side(b2, 'garden').count()) === 0, 'room gone');

  await call(ada, 'PATCH', '/api/settings', { theme: 'light' });
  await sleep(400);
  await side(a, 'bob').click();
  await msg(a, 'see you').hover();
  await os.shot('chat-light', ada);
  console.log('chat: ok');
});

// follow a room, Escape, earlier messages, an old search hit, reload and server restart
await withOS(async (os) => {
  const ada = os.page;
  const bob = await os.newPage();
  await os.register('ada', 'secret1', ada);
  await os.register('bob', 'secret1', bob);
  const call = (p, m, u, b) => os.api(m, u, b, p);
  let c = await os.open('chat', {}, ada);
  const box = () => c.getByRole('textbox', { name: /^Message / });
  await c.getByRole('button', { name: 'Notify me' }).click();
  await c.getByRole('button', { name: 'Notifying' }).waitFor();
  await call(ada, 'POST', '/api/chat/rooms/general/messages', { text: 'needle at the very start' });
  for (let i = 0; i < 215; i++) await call(bob, 'POST', '/api/chat/rooms/general/messages', { text: `line ${i}` });
  await expectText(c.locator('.chat-scroll'), 'line 214');
  await until(async () => c.locator('.chat-scroll').evaluate((e) => e.scrollHeight - e.scrollTop - e.clientHeight < 40), 'stays at the bottom');
  await box().fill('half typed');
  await c.locator('.chat-msg').last().hover();
  await c.locator('.chat-msg').last().getByRole('button', { name: 'Reply' }).click();
  await box().press('Escape');
  assert.equal(await c.locator('.chat-context').count(), 0);
  assert.equal(await box().inputValue(), 'half typed');
  await c.getByLabel('Search messages').fill('needle');
  await c.locator('.chat-hit').click();
  await c.locator('.chat-msg.flash').filter({ hasText: 'needle at the very start' }).waitFor();
  await sleep(2200);
  await expectText(c.locator('.chat-scroll'), 'needle at the very start');
  assert.equal(await box().inputValue(), 'half typed');
  await c.getByRole('button', { name: 'New room' }).click();
  await ada.getByRole('textbox', { name: 'Room name' }).fill('den');
  await ada.getByRole('textbox', { name: 'Room name' }).press('Enter');
  await expectText(c.locator('.chat-header'), '#den');
  await until(async () => JSON.stringify((await call(ada, 'GET', '/api/prefs/shell')).data).includes((await call(ada, 'GET', '/api/prefs/chat')).data.room), 'session saved');
  await os.restart();
  await ada.reload();
  await ada.locator('.dock').waitFor();
  c = ada.locator('.window[data-app="chat"]');
  await expectText(c.locator('.chat-header'), '#den');
  await c.locator('.chat-side').filter({ hasText: 'general' }).click();
  await expectText(c.locator('.chat-scroll'), 'line 214');
  await c.getByRole('button', { name: 'Show earlier messages' }).click();
  await expectText(c.locator('.chat-scroll'), 'needle at the very start');
  assert.equal(await box().inputValue(), 'half typed');
  console.log('chat history: ok');
});
