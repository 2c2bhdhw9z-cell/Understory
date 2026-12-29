// Music, clicked like a person would. Audio is checked through the <audio> element and the WAV bytes.
import { withOS, assert, until, sleep } from '../harness.mjs';

const step = (name) => console.log('  ·', name);

await withOS(async (os) => {
  const { page } = os;
  await page.addInitScript(() => {
    window.__audios = [];
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function (...a) { if (!window.__audios.includes(this)) window.__audios.push(this); return play.apply(this, a); };
  });
  await os.register('ada');
  let win = await os.open('music');
  const app = () => win.locator('.music');
  const data = () => app().evaluate((e) => ({ ...e.dataset }));
  const audio = () => page.evaluate(() => { const a = window.__audios.at(-1); return a && { paused: a.paused, time: a.currentTime, volume: a.volume, muted: a.muted, src: a.getAttribute('src') }; });
  const btn = (name, exact = true) => win.getByRole('button', { name, exact });
  const rows = () => win.locator('.music-track .music-what > span:first-child').allInnerTexts();
  // The queue moves on by itself, so the wanted song may already be the current one.
  const start = async (title) => { const d = await data(); if (d.track !== title || d.state !== 'playing') await btn(`Play ${title}`).click(); };
  const playing = (title) => until(async () => { const d = await data(); return d.track === title && d.state === 'playing'; }, `playing ${title}`);
  const menuItem = (name) => page.getByRole('menuitem', { name, exact: true });
  const more = (title) => btn(`More for ${title}`).click();
  const side = (name) => win.locator('.music-side .side-item', { hasText: name });
  const modal = page.locator('.modal');

  step('empty library, then composed sample tracks');
  await win.getByText('No music yet').waitFor();
  await btn('Add sample tracks').dblclick();
  await until(async () => (await rows()).length === 4, 'four tracks', 40000);
  assert.equal(await page.getByText('Could not add the samples').count(), 0, 'a double click composes once');
  assert.deepEqual(await rows(), ['Firefly Waltz', 'Morning Dew', 'Owl Walk', 'Rain on Ferns']);
  const wav = await page.evaluate(async () => {
    const buf = await (await fetch('/api/fs/raw?path=/Music/Owl%20Walk.wav')).arrayBuffer();
    const v = new DataView(buf);
    const text = (at) => String.fromCharCode(...new Uint8Array(buf, at, 4));
    let peak = 0;
    for (let i = 44; i + 1 < buf.byteLength; i += 2) peak = Math.max(peak, Math.abs(v.getInt16(i, true)));
    return { riff: text(0), wave: text(8), rate: v.getUint32(24, true), size: v.getUint32(40, true), length: buf.byteLength, peak };
  });
  assert.deepEqual([wav.riff, wav.wave, wav.rate, wav.size], ['RIFF', 'WAVE', 32000, wav.length - 44]);
  assert.ok(wav.peak > 3000 && wav.length > 1_000_000, `real audio (peak ${wav.peak})`);
  await btn('Add sample tracks').click();
  await page.getByText('The sample tracks are already in Music').waitFor();

  step('play, pause, space, next, previous');
  await start('Morning Dew');
  await playing('Morning Dew');
  await until(async () => (await audio()).time > 0.5, 'time advances');
  await until(async () => Number(await win.locator('.music-viz').getAttribute('data-level')) > 0.02, 'visualiser moves');
  await btn('Pause').click();
  await until(async () => (await data()).state === 'paused' && (await audio()).paused, 'paused');
  await page.keyboard.press('Space');
  await playing('Morning Dew');
  await btn('Next (Ctrl+Right)').click();
  await playing('Owl Walk');
  await btn('Previous (Ctrl+Left)').click();
  await playing('Morning Dew');

  step('seek, volume, mute');
  await win.getByLabel('Seek').fill('9');
  await until(async () => (await audio()).time >= 9, 'seeked');
  await btn('Previous (Ctrl+Left)').click();
  await until(async () => (await audio()).time < 2 && (await data()).track === 'Morning Dew', 'previous restarts after a few seconds');
  await win.getByLabel('Volume', { exact: true }).fill('0.3');
  await until(async () => Math.abs((await audio()).volume - 0.3) < 0.01, 'volume');
  await btn('Mute (M)').click();
  await until(async () => (await audio()).muted, 'muted');
  await btn('Unmute (M)').click();

  step('repeat and shuffle');
  await btn('Repeat: off (R)').click();
  await btn('Repeat: all (R)').click();
  await btn('Repeat: one (R)').waitFor();
  await win.getByLabel('Seek').fill('16.8');
  await until(async () => (await audio()).time < 3 && (await data()).track === 'Morning Dew', 'repeat one starts over', 8000);
  await btn('Repeat: one (R)').click();
  await start('Rain on Ferns');
  await playing('Rain on Ferns');
  await until(async () => await btn('Next (Ctrl+Right)').isDisabled(), 'end of the queue');
  await win.getByLabel('Seek').fill('14');
  await until(async () => (await data()).state === 'paused', 'stops at the end with repeat off', 10000);
  await btn('Shuffle (S)').click();
  assert.equal(await btn('Shuffle (S)').getAttribute('aria-pressed'), 'true');
  await btn('Play all').click();
  const heard = new Set([(await data()).track]);
  for (let i = 0; i < 3; i++) {
    const was = (await data()).track;
    await btn('Next (Ctrl+Right)').click();
    await until(async () => (await data()).track !== was, 'next shuffled song');
    heard.add((await data()).track);
  }
  assert.equal(heard.size, 4, 'shuffle plays each song once');
  await btn('Shuffle (S)').click();

  step('queue: play next, add, reorder, remove');
  await start('Firefly Waltz');
  await playing('Firefly Waltz');
  await more('Rain on Ferns');
  await menuItem('Play next').click();
  await more('Owl Walk');
  await menuItem('Add to queue').click();
  await side('Queue').click();
  assert.deepEqual(await rows(), ['Firefly Waltz', 'Rain on Ferns', 'Morning Dew', 'Owl Walk', 'Rain on Ferns', 'Owl Walk']);
  await win.locator('.music-track').nth(1).click({ button: 'right' });
  await menuItem('Remove from queue').click();
  await win.locator('.music-track').nth(2).click({ button: 'right' });
  await menuItem('Move up').click();
  await until(async () => (await rows()).join() === 'Firefly Waltz,Owl Walk,Morning Dew,Rain on Ferns,Owl Walk', 'reordered');
  await btn('Clear queue').click();
  await win.getByText('The queue is empty').waitFor();

  step('playlists');
  await btn('New playlist').click();
  await modal.locator('input').fill('Evening');
  await modal.getByRole('button', { name: 'Create' }).click();
  await win.getByText('This playlist is empty').waitFor();
  await side('Library').click();
  for (const t of ['Owl Walk', 'Morning Dew']) {
    await more(t);
    await menuItem('Add to “Evening”').click();
  }
  await side('Evening').click();
  await until(async () => (await rows()).join() === 'Owl Walk,Morning Dew', 'two songs in Evening');
  await btn('Play all').click();
  await playing('Owl Walk');
  await more('Morning Dew');
  await menuItem('Move up').click();
  await until(async () => (await rows()).join() === 'Morning Dew,Owl Walk', 'reordered playlist');
  await more('Owl Walk');
  await menuItem('Remove from playlist').click();
  await until(async () => (await rows()).join() === 'Morning Dew', 'removed');
  await btn('Rename playlist').click();
  await modal.locator('input').fill('Night');
  await modal.getByRole('button', { name: 'Rename' }).click();
  await side('Night').waitFor();
  const saved = (await os.api('GET', '/api/db/playlists')).data;
  assert.deepEqual([saved.length, saved[0].name, saved[0].tracks.length], [1, 'Night', 1]);

  step('drag songs onto playlists and to reorder; Delete removes');
  await side('Library').click();
  await win.locator('.music-track', { hasText: 'Rain on Ferns' }).dragTo(side('Night'));
  await side('Night').click();
  await until(async () => (await rows()).join() === 'Morning Dew,Rain on Ferns', 'dropped on the playlist');
  await win.locator('.music-track', { hasText: 'Rain on Ferns' }).dragTo(win.locator('.music-track', { hasText: 'Morning Dew' }));
  await until(async () => (await rows()).join() === 'Rain on Ferns,Morning Dew', 'dragged up');
  await btn('More for Morning Dew').focus();
  await page.keyboard.press('Delete');
  await until(async () => (await rows()).join() === 'Rain on Ferns', 'Delete removes');

  step('now playing view with bars and wave');
  await side('Library').click();
  await start('Firefly Waltz');
  await playing('Firefly Waltz');
  await btn('Open Now playing').click();
  const big = win.getByRole('img', { name: 'Large visualiser' });
  await until(async () => Number(await big.getAttribute('data-level')) > 0.02, 'bars move');
  await win.getByRole('tab', { name: 'Wave' }).click();
  await until(async () => Number(await big.getAttribute('data-level')) > 0.02, 'wave moves');
  await os.shot('music-now');

  step('upload by drop keeps both copies on a name clash');
  await side('Library').click();
  const dropFile = () => page.evaluate(async () => {
    const bytes = await (await fetch('/api/fs/raw?path=/Music/Owl%20Walk.wav')).arrayBuffer();
    const dt = new DataTransfer();
    dt.items.add(new File([bytes], 'My Recording.wav', { type: 'audio/wav' }));
    dt.items.add(new File(['x'], 'notes.txt', { type: 'text/plain' }));
    const el = document.querySelector('.window[data-app="music"] .music');
    for (const type of ['dragover', 'drop']) el.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt }));
  });
  await dropFile();
  await until(async () => (await rows()).includes('My Recording'), 'uploaded');
  await dropFile();
  await until(async () => (await rows()).includes('My Recording (2)'), 'second copy');
  await win.getByLabel('Choose audio files').setInputFiles({ name: 'Picked.wav', mimeType: 'audio/wav', buffer: Buffer.from(await page.evaluate(async () => [...new Uint8Array(await (await fetch('/api/fs/raw?path=/Music/Owl%20Walk.wav')).arrayBuffer())])) });
  await until(async () => (await rows()).includes('Picked'), 'picked file uploaded');

  step('rename, sort by newest, download');
  await more('Picked');
  await menuItem('Rename file…').click();
  await modal.locator('input').fill('Field Notes');
  await modal.getByRole('button', { name: 'Rename' }).click();
  await until(async () => (await rows()).includes('Field Notes'), 'renamed');
  await win.getByRole('tab', { name: 'Newest' }).click();
  await until(async () => (await rows())[0] === 'Field Notes', 'newest first');
  await more('Field Notes');
  const [download] = await Promise.all([page.waitForEvent('download'), menuItem('Download').click()]);
  assert.equal(download.suggestedFilename(), 'Field Notes.wav');
  await win.getByRole('tab', { name: 'A–Z' }).click();
  await more('Field Notes');
  await menuItem('Rename file…').click();
  await modal.locator('input').fill('Picked');
  await modal.getByRole('button', { name: 'Rename' }).click();
  await until(async () => (await rows()).includes('Picked'), 'renamed back');

  step('move a file to the trash and undo');
  await more('Picked');
  await menuItem('Move file to Trash').click();
  await until(async () => !(await rows()).includes('Picked'), 'trashed');
  await page.locator('.toast').getByRole('button', { name: 'Undo' }).click();
  await until(async () => (await rows()).includes('Picked'), 'restored');
  await btn('More for Picked').focus();
  await page.keyboard.press('Delete');
  await until(async () => !(await rows()).includes('Picked'), 'Delete key trashes');
  await page.locator('.toast').getByRole('button', { name: 'Undo' }).last().click();
  await until(async () => (await rows()).includes('Picked'), 'restored again');

  step('keeps playing when minimised, stops when closed');
  await start('Morning Dew');
  await playing('Morning Dew');
  await os.shot('music-main');
  await win.getByRole('button', { name: 'Minimize', exact: true }).click();
  const before = (await audio()).time;
  await sleep(900);
  const after = await audio();
  assert.ok(!after.paused && after.time > before + 0.5, 'still playing while minimised');
  await win.evaluate((el) => el.classList.contains('hidden')).then((hidden) => assert.ok(hidden));
  await page.evaluate(async () => { const { apps } = await import('/core/apps.js'); await apps.open('music'); });
  await win.getByRole('button', { name: 'Close', exact: true }).click();
  await until(async () => (await audio()).paused && !(await audio()).src, 'silent after closing');

  step('reload keeps the queue and place; a file opened from Files plays');
  win = await os.open('music');
  await until(async () => (await data()).track === 'Morning Dew' && (await data()).state === 'paused', 'the same song is ready');
  await page.reload();
  await page.locator('.dock').waitFor();
  win = page.locator('.window[data-app="music"]');
  await until(async () => (await data()).track === 'Morning Dew', 'after reload');
  await win.getByRole('button', { name: 'Close', exact: true }).click();
  await page.evaluate(async () => { const { apps } = await import('/core/apps.js'); await apps.openPath('/Music/Owl Walk.wav'); });
  win = page.locator('.window[data-app="music"]');
  await playing('Owl Walk');
  await page.evaluate(async () => { const { apps } = await import('/core/apps.js'); await apps.openPath('/Music/Rain on Ferns.wav'); });
  await playing('Rain on Ferns');

  step('narrow window, light theme');
  await os.api('PATCH', '/api/settings', { theme: 'light' });
  await page.reload();
  await page.locator('.dock').waitFor();
  win = page.locator('.window[data-app="music"]');
  await win.locator('.music-track').first().waitFor();
  await page.setViewportSize({ width: 540, height: 800 });
  await os.shot('music-narrow-light');
});
console.log('music ok');
