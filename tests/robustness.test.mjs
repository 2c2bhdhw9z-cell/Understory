import { withOS, assert } from './harness.mjs';

// Requests that once broke things: deeply nested JSON, mangled addresses, a full trash.
await withOS(async (os) => {
  const { page, base } = os;
  await os.register('rob');
  const send = (method, url, body) => page.evaluate(async ([m, u, b]) => (await fetch(u, { method: m, headers: { 'X-Understory': '1' }, body: b })).status, [method, url, body]);
  const deep = `{"a":${'['.repeat(100000)}${']'.repeat(100000)}}`;

  assert.equal(await send('POST', '/api/db/notes', deep), 400);
  assert.equal(await send('PATCH', '/api/settings', deep), 400);
  assert.equal((await os.api('POST', '/api/db/notes', { title: 'still saves' })).status, 200);
  assert.equal((await os.api('GET', '/api/settings')).status, 200);
  assert.equal(await send('POST', '/api/auth/unlock', '{"password":{"toString":1}}'), 400);
  assert.equal((await fetch(`${base}//`)).status, 400);

  for (const n of [1, 2, 3]) {
    await os.api('POST', '/api/fs/mkdir', { path: `/Documents/old${n}/inner` });
    await os.api('POST', '/api/fs/trash', { path: `/Documents/old${n}` });
  }
  assert.equal((await os.api('GET', '/api/fs/trash')).data.length, 3);
  assert.equal((await os.api('POST', '/api/fs/empty-trash', {})).status, 200);
  assert.deepEqual((await os.api('GET', '/api/fs/trash')).data, []);
  assert.deepEqual((await os.api('GET', '/api/fs/list?path=/Documents')).data, []);
  console.log('robustness ok');
});
