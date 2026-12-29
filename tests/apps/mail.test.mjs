import { withOS, expectText, assert, until, sleep } from '../harness.mjs';
import { unzip } from '../../server/lib/zip.js';

await withOS(async (os) => {
  const ada = os.page;
  const bob = await os.newPage();
  const eve = await os.newPage();
  await os.register('ada', 'secret1', ada);
  await os.register('bob', 'secret1', bob);
  await os.register('eve', 'secret1', eve);
  const call = async (p, method, url, body) => (await os.api(method, url, body, p));

  // welcome letter and unread count
  const a = await os.open('mail', {}, ada);
  await expectText(a.locator('.mail-list'), 'Welcome to Understory Mail');
  await expectText(a.locator('.sidebar'), '1');
  await a.locator('.mail-item').first().click();
  await expectText(a.locator('.mail-reader'), 'hello, and welcome'.replace('h', 'H'));
  assert.equal(await a.getByRole('button', { name: 'Reply', exact: true }).count(), 0);

  // compose with autocomplete, two recipients, markdown body, an attachment; slow typing survives autosave
  await call(ada, 'POST', '/api/fs/mkdir', { path: '/Documents' });
  await ada.evaluate(async () => { await fetch('/api/fs/write?path=/Documents/report.txt', { method: 'PUT', headers: { 'X-Understory': '1' }, body: 'quarterly numbers' }); });
  await a.getByRole('button', { name: 'Compose' }).click();
  const to = a.getByRole('textbox', { name: 'To' });
  await os.type(to, 'bo');
  await a.getByRole('option', { name: /bob/ }).waitFor();
  await to.press('Enter');
  await os.type(to, 'ev');
  await to.press('Enter');
  await os.type(a.getByLabel('Subject'), 'Plans <b>now</b>');
  const text = a.getByLabel('Message');
  await os.type(text, 'Hello **both**');
  await sleep(1500);
  await text.pressSequentially(', see file.', { delay: 60 });
  assert.equal(await text.inputValue(), 'Hello **both**, see file.');
  await a.getByRole('button', { name: 'Attach from Files' }).click();
  await ada.locator('.modal').getByRole('button', { name: 'report.txt' }).click();
  await ada.locator('.modal').getByRole('button', { name: 'Open', exact: true }).click();
  await expectText(a.locator('.mail-atts'), 'report.txt');
  await os.shot('mail-compose', ada);

  // the draft survives a reload
  await expectText(a.locator('.mail-compose'), 'Saved');
  await ada.reload();
  await ada.locator('.dock').waitFor();
  const a2 = await os.open('mail', {}, ada);
  await a2.locator('.sidebar').getByRole('button', { name: /Drafts/ }).click();
  await a2.locator('.mail-item').first().click();
  await expectText(a2.getByLabel('Message'), 'Hello **both**, see file.');
  assert.equal(await a2.locator('.mail-chips .chip').count(), 2);
  await a2.getByRole('button', { name: 'Send' }).click();
  await a2.locator('.sidebar').getByRole('button', { name: /Sent/ }).click();
  await expectText(a2.locator('.mail-list'), 'Plans <b>now</b>');

  // bob is told with the app closed, reads it and saves the file
  await expectText(bob.locator('.toasts'), 'New mail from ada');
  await bob.locator('.toast').filter({ hasText: 'New mail from ada' }).getByRole('button', { name: 'Open' }).click();
  const b = bob.locator('.window[data-app="mail"]');
  await expectText(b.locator('.mail-letter'), 'see file.');
  assert.equal(await b.locator('.mail-body strong').innerText(), 'both');
  await b.getByRole('button', { name: 'Save to Files' }).click();
  await bob.locator('.modal').getByRole('button', { name: 'Choose', exact: true }).click();
  await until(async () => (await call(bob, 'GET', '/api/fs/list?path=/Downloads')).data.some((f) => f.name === 'report.txt'), 'file saved');
  await os.shot('mail-reader', bob);

  // privacy: ids from one mailbox mean nothing in another
  const adaBox = (await call(ada, 'GET', '/api/mail')).data;
  const sent = adaBox.find((m) => m.folder === 'sent');
  for (const who of [bob, eve]) {
    assert.equal((await call(who, 'PATCH', `/api/mail/${sent.id}`, { read: true })).status, 404);
    assert.equal((await call(who, 'GET', `/api/mail/${sent.id}/att/${sent.attachments[0].id}`)).status, 404);
    assert.equal((await call(who, 'DELETE', `/api/mail/${sent.id}`)).status, 404);
  }
  assert.equal((await call(bob, 'PATCH', '/api/mail/__proto__', { read: true })).status, 404);

  // reply all reaches the sender and the other recipient, not the person replying
  await b.getByRole('button', { name: 'Reply all' }).click();
  await expectText(b.getByLabel('Subject'), 'Re: Plans');
  assert.equal(await b.locator('.mail-chips .chip').count(), 2);
  await b.getByLabel('Message').pressSequentially('Sounds good', { delay: 30 });
  await b.getByRole('button', { name: 'Send' }).click();
  await until(async () => (await call(ada, 'GET', '/api/mail')).data.some((m) => m.folder === 'inbox' && m.subject.startsWith('Re: Plans')), 'reply arrives');
  await until(async () => (await call(eve, 'GET', '/api/mail')).data.some((m) => m.subject.startsWith('Re: Plans')), 'eve gets reply all');

  // forward carries the attachment; hostile markup stays inert
  const got = (await call(bob, 'GET', '/api/mail')).data.find((m) => m.folder === 'inbox' && m.attachments.length);
  const fwd = (await call(bob, 'POST', '/api/mail/drafts', { forwardOf: got.id })).data;
  assert.equal(fwd.attachments.length, 1);
  await call(bob, 'POST', `/api/mail/drafts/${fwd.id}/send`, { to: ['ada'], subject: '<img src=x onerror=alert(1)>', body: '<style>body{display:none}</style><img src="https://example.com/t.png" alt="pix"><script>alert(1)</script>\n\n[link](https://example.com)' });
  await a2.locator('.sidebar').getByRole('button', { name: /Inbox/ }).click();
  await a2.locator('.mail-item').filter({ hasText: 'onerror' }).click();
  await expectText(a2.locator('.mail-letter h2'), '<img src=x onerror=alert(1)>');
  assert.equal(await a2.locator('.mail-body style, .mail-body img, .mail-body script').count(), 0);
  assert.equal(await a2.locator('.mail-body a').getAttribute('target'), '_blank');

  // search, star, archive, trash, restore, delete forever
  await a2.getByLabel('Search mail').fill('sounds good');
  await until(async () => (await a2.locator('.mail-item').count()) === 1, 'one search hit');
  await a2.getByLabel('Search mail').fill('');
  await a2.locator('.mail-item').filter({ hasText: 'Re: Plans' }).click();
  await a2.locator('.mail-actions').getByRole('button', { name: 'Star' }).click();
  await a2.locator('.sidebar').getByRole('button', { name: 'Starred' }).click();
  await expectText(a2.locator('.mail-list'), 'Re: Plans');
  await a2.locator('.mail-item').first().click();
  await a2.getByRole('button', { name: 'Archive', exact: true }).last().click();
  await a2.locator('.sidebar').getByRole('button', { name: 'Archive' }).click();
  await expectText(a2.locator('.mail-list'), 'Re: Plans');
  await a2.locator('.mail-item').first().click({ button: 'right' });
  await ada.getByRole('menuitem', { name: 'Move to Trash' }).click();
  await a2.locator('.sidebar').getByRole('button', { name: 'Trash' }).click();
  await a2.locator('.mail-item').first().click();
  await a2.getByRole('button', { name: 'Delete forever' }).click();
  await ada.getByRole('button', { name: 'Delete', exact: true }).click();
  await expectText(a2.locator('.mail-list'), 'The trash is empty');

  // a name that is not an account blocks Send; picture attachments are shown
  await ada.evaluate(async () => { await fetch('/api/fs/write?path=/Documents/dot.svg', { method: 'PUT', headers: { 'X-Understory': '1' }, body: '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><circle cx="20" cy="20" r="18" fill="teal"/></svg>' }); });
  await a2.locator('.sidebar').getByRole('button', { name: /Inbox/ }).click();
  await a2.getByRole('button', { name: 'Compose' }).click();
  await os.type(a2.getByRole('textbox', { name: 'To' }), 'bob');
  await a2.getByRole('textbox', { name: 'To' }).press('Enter');
  await os.type(a2.getByRole('textbox', { name: 'To' }), 'nobody');
  await a2.getByLabel('Subject').fill('picture');
  await a2.getByRole('button', { name: 'Send' }).click();
  await expectText(ada.locator('.toasts'), '“nobody” is not an account here');
  await a2.getByRole('textbox', { name: 'To' }).fill('');
  await a2.getByRole('button', { name: 'Attach from Files' }).click();
  await ada.locator('.modal').getByRole('button', { name: 'dot.svg' }).click();
  await ada.locator('.modal').getByRole('button', { name: 'Open', exact: true }).click();
  await expectText(a2.locator('.mail-atts'), 'dot.svg');
  await a2.getByRole('button', { name: 'Send' }).click();
  await b.locator('.sidebar').getByRole('button', { name: /Inbox/ }).click();
  await b.locator('.mail-item').filter({ hasText: 'picture' }).click();
  await until(async () => b.locator('.mail-pictures img').evaluate((i) => i.complete && i.naturalWidth === 40), 'picture shown');

  // Settings > Export carries this person's letters and their attachments
  const zipped = await ada.evaluate(async () => Array.from(new Uint8Array(await (await fetch('/api/account/export')).arrayBuffer())));
  const files = new Map(unzip(Buffer.from(zipped)).map((e) => [e.name, e.data]));
  const letters = JSON.parse(files.get('mail/letters.json'));
  const withReport = letters.find((l) => l.folder === 'sent' && l.attachments.some((a) => a.endsWith('report.txt')));
  assert.equal(String(files.get(withReport.attachments[0])), 'quarterly numbers');

  // narrow window and light theme
  await a2.locator('.sidebar').getByRole('button', { name: /Inbox/ }).click();
  await a2.locator('.mail-item').first().click();
  await os.shot('mail-main', ada);
  await call(ada, 'PATCH', '/api/settings', { theme: 'light' });
  await sleep(400);
  await os.shot('mail-light', ada);
  console.log('mail: ok');
});

// drafts: discard, restore, reload while typing; forward and reply from Sent
await withOS(async (os) => {
  const ada = os.page;
  const bob = await os.newPage();
  await os.register('ada', 'secret1', ada);
  await os.register('bob', 'secret1', bob);
  const call = (p, m, u, b) => os.api(m, u, b, p);
  let a = await os.open('mail', {}, ada);

  await a.getByRole('button', { name: 'Compose' }).click();
  await a.getByRole('button', { name: 'Discard' }).click();
  await until(async () => (await call(ada, 'GET', '/api/mail')).data.length === 1, 'blank draft gone');

  await a.getByRole('button', { name: 'Compose' }).click();
  await a.getByRole('textbox', { name: 'To' }).waitFor();
  await a.locator('.mail-item').first().click();
  await until(async () => (await call(ada, 'GET', '/api/mail')).data.length === 1, 'blank draft removed');

  await a.getByRole('button', { name: 'Compose' }).click();
  await os.type(a.getByLabel('Message'), 'keep me');
  await a.getByRole('button', { name: 'Discard' }).click();
  await a.locator('.sidebar').getByRole('button', { name: 'Trash' }).click();
  await a.locator('.mail-item').first().click();
  await expectText(a.locator('.mail-letter'), 'keep me');
  await a.getByRole('button', { name: 'Move back' }).click();
  await a.locator('.sidebar').getByRole('button', { name: /Drafts/ }).click();
  await a.locator('.mail-item').first().click();
  await expectText(a.getByLabel('Message'), 'keep me');

  await a.getByLabel('Message').press('End');
  await a.getByLabel('Message').pressSequentially(' until the end', { delay: 20 });
  await ada.reload();
  await ada.locator('.dock').waitFor();
  await until(async () => (await call(ada, 'GET', '/api/mail')).data.some((m) => m.body === 'keep me until the end'), 'flushed');
  a = ada.locator('.window[data-app="mail"]');
  await a.waitFor();
  await expectText(a.getByLabel('Message'), 'keep me until the end');

  await a.getByRole('textbox', { name: 'To' }).fill('bob');
  await a.getByRole('textbox', { name: 'To' }).press('Tab');
  await a.getByLabel('Subject').fill('kept');
  await a.getByLabel('Message').press('Control+Enter');
  await a.locator('.sidebar').getByRole('button', { name: 'Sent' }).click();
  await a.locator('.mail-item').first().click();
  await a.getByRole('button', { name: 'Forward' }).click();
  await expectText(a.getByLabel('Subject'), 'Fwd: kept');
  await expectText(a.getByLabel('Message'), 'Forwarded letter');
  await a.getByRole('button', { name: 'Discard' }).click();
  await a.locator('.mail-item').first().click();
  await a.getByRole('button', { name: 'Reply', exact: true }).click();
  await expectText(a.locator('.mail-chips'), 'bob');
  await expectText(a.getByLabel('Subject'), 'Re: kept');
  console.log('mail drafts: ok');
});
