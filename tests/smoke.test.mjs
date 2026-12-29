import { withOS, assert, sleep } from './harness.mjs';

// Every installed app opens without an error, in one session, and the desktop survives a reload.
await withOS(async (os) => {
  const { page } = os;
  await os.register('smoke');
  const apps = (await os.api('GET', '/api/apps')).data;
  const broken = [];
  for (const app of apps) {
    const before = os.errors.length;
    const win = await os.open(app.id);
    await sleep(250);
    if (await win.getByText(' could not start').count()) broken.push(`${app.id}: could not start`);
    if (os.errors.length > before) broken.push(`${app.id}: ${os.errors.slice(before).join(' | ').slice(0, 200)}`);
  }
  await os.shot('smoke-all');
  await page.reload();
  await page.locator('.dock').waitFor();
  await sleep(1200);
  assert.deepEqual(broken, []);
  console.log(`smoke ok: ${apps.length} apps (${apps.map((a) => a.id).join(' ')})`);
});
