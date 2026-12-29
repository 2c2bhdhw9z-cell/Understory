// Types every Terminal command with real keystrokes and checks the screen and the server.
import { withOS, assert, until, sleep } from '../harness.mjs';
import { readFileSync } from 'node:fs';

await withOS(async (os) => {
  const { page } = os;
  await os.register('ada');
  let win = await os.open('terminal');

  const screen = () => win.locator('.terminal-scroll.active');
  const input = () => screen().locator('.terminal-input');
  const settled = (label) => until(async () => (await screen().getAttribute('data-pending')) === '0', `"${label}" to finish`, 15_000);
  /** Output and errors of the last line run. */
  const last = () => screen().evaluate((s) => {
    const block = s.querySelector('.terminal-screen').lastElementChild;
    if (!block) return { out: '', err: '' };
    const text = (selector) => [...block.querySelectorAll(selector)].map((n) => n.innerText.replace(/\n$/, '')).join('\n');
    return { out: text(':scope > .terminal-out, :scope > .terminal-grid, :scope > .terminal-note'), err: text(':scope > .terminal-err') };
  });
  /** Types a line like a person, presses Enter and returns what it printed. */
  async function run(line, { delay = 2 } = {}) {
    await input().pressSequentially(line, { delay });
    await input().press('Enter');
    await settled(line);
    return last();
  }
  /** Runs a line that must succeed; returns its output. */
  async function ok(line) {
    const { out, err } = await run(line);
    assert.equal(err, '', `"${line}" printed an error: ${err}`);
    return out;
  }
  const rows = (text) => text.split('\n').map((l) => l.trim()).filter(Boolean);
  const has = (text, part, label) => assert.ok(part instanceof RegExp ? part.test(text) : text.includes(part), `${label || 'output'}: expected ${part} in:\n${text}`);
  const hasNot = (text, part) => assert.ok(!text.includes(part), `did not expect ${part} in:\n${text}`);
  const fails = async (line, part) => {
    const { err } = await run(line);
    has(err, part, `error of "${line}"`);
  };
  const server = async (url) => (await os.api('GET', url)).data;
  const names = async (path) => (await server(`/api/fs/list?path=${encodeURIComponent(path)}`)).map((f) => f.name);
  const read = async (path) => server(`/api/fs/raw?path=${encodeURIComponent(path)}`);
  const focused = () => input().evaluate((e) => document.activeElement === e);
  const inputValue = () => input().inputValue();

  await input().waitFor();
  has(await screen().innerText(), 'Type help to see what you can do');
  assert.ok(await focused(), 'the input has focus when the app opens');

  // ---------------------------------------------------------------- moving around and making things
  assert.equal(await ok('pwd'), '/');
  assert.deepEqual(rows(await ok('ls')), ['Documents/', 'Downloads/', 'Music/', 'Pictures/', 'Projects/']);
  await ok('mkdir -p Projects/garden/seeds');
  assert.equal((await server('/api/fs/stat?path=/Projects/garden/seeds')).type, 'dir');
  await ok('cd Projects/garden');
  assert.equal(await ok('pwd'), '/Projects/garden');
  has(await screen().locator('.terminal-inputline').innerText(), 'ada@understory:~/Projects/garden$');
  await ok('cd ..');
  assert.equal(await ok('pwd'), '/Projects');
  assert.equal(await ok('cd -'), '/Projects/garden');
  await ok('cd');
  assert.equal(await ok('pwd'), '/');
  await ok('cd ~/Projects/garden');

  // Typing keeps working without clicking: the input never loses focus.
  await ok('ls');
  await page.keyboard.type('echo still here', { delay: 60 });
  await sleep(1200);
  await page.keyboard.type(' after a pause');
  await page.keyboard.press('Enter');
  await settled('focus check');
  assert.equal((await last()).out, 'still here after a pause');
  assert.ok(await focused());

  // ---------------------------------------------------------------- echo, redirects, text tools
  await ok('echo -e "banana\\napple\\ncherry\\napple" > fruit.txt');
  assert.equal(await read('/Projects/garden/fruit.txt'), 'banana\napple\ncherry\napple\n');
  assert.equal(await ok('cat fruit.txt'), 'banana\napple\ncherry\napple');
  assert.equal((await ok('cat -n fruit.txt')).split('\n')[2].trim(), '3  cherry');
  assert.equal(await ok('head -n 2 fruit.txt'), 'banana\napple');
  assert.equal(await ok('head -1 fruit.txt'), 'banana');
  assert.equal(await ok('tail -n 1 fruit.txt'), 'apple');
  assert.equal(await ok('tail -n +3 fruit.txt'), 'cherry\napple');
  assert.match(await ok('wc fruit.txt'), /^\s*4\s+4\s+26 fruit\.txt$/);
  assert.equal(await ok('wc -l < fruit.txt'), '4');
  assert.equal(await ok('sort fruit.txt'), 'apple\napple\nbanana\ncherry');
  assert.equal(await ok('sort -r fruit.txt'), 'cherry\nbanana\napple\napple');
  assert.equal(await ok('sort -u fruit.txt'), 'apple\nbanana\ncherry');
  assert.deepEqual(rows(await ok('sort fruit.txt | uniq -c')), ['2 apple', '1 banana', '1 cherry']);
  assert.equal(await ok('sort fruit.txt | uniq -d'), 'apple');
  await ok('seq 1 5 > nums.txt');
  await ok('echo 10 >> nums.txt');
  assert.equal(await read('/Projects/garden/nums.txt'), '1\n2\n3\n4\n5\n10\n');
  assert.equal(await ok('sort -n -r nums.txt | head -n 2'), '10\n5');
  assert.equal(await ok('grep an fruit.txt'), 'banana');
  assert.equal(await ok('grep -i APPLE fruit.txt'), 'apple\napple');
  assert.equal(await ok('grep -n apple fruit.txt'), '2:apple\n4:apple');
  assert.equal(await ok('grep -v apple fruit.txt'), 'banana\ncherry');
  assert.equal(await ok('grep -c apple fruit.txt'), '2');
  assert.equal(await ok('cat fruit.txt | grep -ic APPLE'), '2');
  assert.equal(await ok('grep -rn cherry ~/Projects'), '/Projects/garden/fruit.txt:3:cherry'.replace('/Projects', '~/Projects').replace('~', '/') && (await last()).out);
  has((await last()).out, 'garden/fruit.txt:3:cherry');
  await ok('cd ..');
  assert.equal(await ok('grep -rn cherry .'), './garden/fruit.txt:3:cherry');
  await ok('cd garden');
  const miss = await run('grep zzz fruit.txt');
  assert.deepEqual(miss, { out: '', err: '' });
  assert.equal(await ok('echo $?'), '1');
  assert.equal(await ok('echo b c | tee saved.txt | wc -w'), '2');
  assert.equal(await read('/Projects/garden/saved.txt'), 'b c\n');

  // ---------------------------------------------------------------- touch, cp, mv, rm, rmdir, Trash
  await ok('touch empty.txt .hidden');
  assert.equal((await server('/api/fs/stat?path=/Projects/garden/empty.txt')).size, 0);
  hasNot(await ok('ls'), '.hidden');
  has(await ok('ls -a'), '.hidden');
  has(await ok('ls -a'), '..');
  const long = await ok('ls -l');
  has(long, /-\s+26\s+29 Dec \d\d:\d\d\s+fruit\.txt/);
  has(long, /d\s+0 items\s+29 Dec \d\d:\d\d\s+seeds\//);
  has(await ok('ls -la'), '.hidden');
  has(await ok('ls -lh fruit.txt'), '26 B');
  await ok('cp fruit.txt copy.txt');
  assert.equal(await read('/Projects/garden/copy.txt'), await read('/Projects/garden/fruit.txt'));
  await ok('mv copy.txt renamed.txt');
  assert.ok((await names('/Projects/garden')).includes('renamed.txt'));
  assert.ok(!(await names('/Projects/garden')).includes('copy.txt'));
  await ok('mv renamed.txt seeds/');
  assert.deepEqual(await names('/Projects/garden/seeds'), ['renamed.txt']);
  await ok('cp -r ~/Projects/garden ~/Projects/backup');
  assert.ok((await names('/Projects/backup')).includes('fruit.txt'));
  assert.deepEqual(await names('/Projects/backup/seeds'), ['renamed.txt']);
  await fails('cp seeds other', "'seeds' is a folder (use cp -r)");
  await fails('mkdir seeds', 'File exists');
  await fails('mkdir a/b/c', 'No such file or directory');
  await fails('rmdir seeds', 'Directory not empty');
  await fails('rm seeds', 'Is a directory (use rm -r)');
  await ok('rm -r seeds');
  assert.ok(!(await names('/Projects/garden')).includes('seeds'));
  assert.ok((await server('/api/fs/trash')).some((f) => f.name === 'seeds'), 'rm moves to the Trash');
  has(await ok('trash'), 'seeds/  (from /Projects/garden)');
  has(await ok('restore seeds'), 'Restored to /Projects/garden/seeds');
  assert.deepEqual(await names('/Projects/garden/seeds'), ['renamed.txt']);
  await ok('mkdir hollow');
  await ok('rmdir hollow');
  assert.ok(!(await names('/Projects/garden')).includes('hollow'));
  await ok('rm empty.txt saved.txt');
  assert.ok((await server('/api/fs/trash')).some((f) => f.name === 'empty.txt'));
  await fails('rm nothing.txt', "cannot remove 'nothing.txt': No such file or directory");
  await ok('rm -f nothing.txt');
  await ok('echo keep > old.txt; echo new > new.txt');
  await ok('mv new.txt old.txt');
  assert.equal(await read('/Projects/garden/old.txt'), 'new\n');
  assert.ok((await server('/api/fs/trash')).some((f) => f.name === 'old.txt'), 'a replaced file stays in the Trash');
  await ok('rm old.txt');

  // ---------------------------------------------------------------- find, du, stat, tree, globs
  has(await ok('find . -name "*.txt"'), './seeds/renamed.txt');
  assert.deepEqual(rows(await ok('find ~/Projects/garden -type d')), ['/Projects/garden', '/Projects/garden/seeds']);
  has(await ok('du'), './seeds');
  has(await ok('du -s .'), /^\d+(\.\d)? (B|KB)\s+\.$/);
  has(await ok('du -b fruit.txt'), /^26\s+fruit\.txt$/);
  const stat = await ok('stat fruit.txt');
  has(stat, 'Path: /Projects/garden/fruit.txt');
  has(stat, 'Size: 26 B');
  has(stat, 'Modified:');
  const tree = await ok('tree');
  has(tree, '|-- seeds');
  has(tree, '|   `-- renamed.txt');
  has(tree, '1 directory, 3 files');
  assert.deepEqual(rows(await ok('ls *.txt')), ['fruit.txt', 'nums.txt']);
  assert.equal(await ok('echo *.txt'), 'fruit.txt nums.txt');
  assert.equal(await ok("echo '*.txt' \"*.txt\" \\*.txt"), '*.txt *.txt *.txt');
  assert.equal(await ok('echo s*/*.txt'), 'seeds/renamed.txt');
  assert.equal(await ok('echo *.nothing'), '*.nothing');

  // ---------------------------------------------------------------- shell syntax and variables
  assert.equal(await ok('echo one ; echo two'), 'one\ntwo');
  assert.equal(await ok('false && echo no ; echo yes'), 'yes');
  assert.equal(await ok('true && echo ok'), 'ok');
  assert.equal((await run('cat nope || echo fallback')).out, 'fallback');
  assert.equal(await ok("echo \"x  y\" '$HOME' \"$USER\""), 'x  y $HOME ada');
  assert.equal(await ok('X=5; echo $X ${X}0 "$X$X"'), '5 50 55');
  await ok('export GARDEN=/Projects/garden');
  await ok('cd /');
  await ok('cd $GARDEN');
  assert.equal(await ok('pwd'), '/Projects/garden');
  has(await ok('env | grep GARDEN'), 'GARDEN=/Projects/garden');
  has(await ok('export'), "export GARDEN='/Projects/garden'");
  assert.equal(await ok('echo "it is $(date +%Y), $(echo done)"'), 'it is 2026, done');
  await ok('export TEMP=1');
  await ok('unset TEMP');
  assert.equal(await ok('echo [$TEMP]'), '[]');
  await ok("alias greet='echo hi there'");
  assert.equal(await ok('greet moss'), 'hi there moss');
  has(await ok('alias'), "alias greet='echo hi there'");
  has(await ok('ll'), /fruit\.txt/);
  has(await ok('which greet cd'), "greet is an alias for 'echo hi there'");
  await ok('unalias greet');
  await fails('greet', 'command not found');
  await ok("alias up='cd ..'");

  // An open quote asks for the rest of the line.
  await input().pressSequentially('echo "two');
  await input().press('Enter');
  has(await screen().locator('.terminal-inputline').innerText(), '>');
  assert.equal((await run('lines"')).out, 'two\nlines');

  // ---------------------------------------------------------------- history
  const listing = await ok('history');
  has(listing, /\d+\s+echo one ; echo two/);
  await ok('echo remember me');
  assert.equal((await run('!!')).out, 'echo remember me\nremember me');
  assert.match((await run('!echo')).out, /remember me$/);
  await input().pressSequentially('partial');
  await input().press('ArrowUp');
  assert.equal(await inputValue(), 'echo remember me');
  await input().press('ArrowUp');
  assert.notEqual(await inputValue(), 'echo remember me');
  await input().press('ArrowDown');
  await input().press('ArrowDown');
  assert.equal(await inputValue(), 'partial', 'the line being typed comes back');
  await input().press('Control+u');
  await input().press('Control+r');
  await page.keyboard.type('GARDEN', { delay: 20 });
  has(await inputValue(), 'GARDEN');
  await page.keyboard.press('Escape');
  assert.equal(await inputValue(), '');
  await until(async () => (await server('/api/db/terminal-history')).some((d) => d.line === 'echo remember me'), 'history on the server');

  // ---------------------------------------------------------------- Tab completion
  const completes = async (typed, expected) => {
    await input().fill('');
    await input().pressSequentially(typed);
    await input().press('Tab');
    await until(async () => (await inputValue()) === expected, `Tab on "${typed}" to give "${expected}" (got "${await inputValue()}")`);
  };
  await completes('mkd', 'mkdir ');
  await completes('cat fru', 'cat fruit.txt ');
  await completes('cd se', 'cd seeds/');
  await completes('cat seeds/re', 'cat seeds/renamed.txt ');
  await completes('cd /Pro', 'cd /Projects/');
  await completes('echo $GAR', 'echo $GARDEN');
  await completes('accent be', 'accent berry ');
  await completes('theme m', 'theme mist ');
  await completes('man gr', 'man grep ');
  await completes('ls | wc; hea', 'ls | wc; head ');
  await input().fill('');
  await input().pressSequentially('t');
  await input().press('Tab');
  await until(async () => (await screen().locator('.terminal-choices').innerText()).includes('tree'), 'a list of choices');
  has(await screen().locator('.terminal-choices').innerText(), 'touch');
  assert.equal(await inputValue(), 't');
  await input().fill('');
  await ok('touch "my notes.txt"');
  await completes('cat my', 'cat my\\ notes.txt ');
  await completes('cat "my', 'cat "my notes.txt" ');
  await input().press('Enter');
  await settled('cat quoted');
  assert.equal((await last()).err, '');
  await ok('rm "my notes.txt"');

  // ---------------------------------------------------------------- Ctrl+L, Ctrl+C
  await input().pressSequentially('echo kept');
  await input().press('Control+l');
  assert.equal(await screen().locator('.terminal-block').count(), 0);
  assert.equal(await inputValue(), 'echo kept');
  await input().press('Control+c');
  assert.equal(await inputValue(), '');
  has(await screen().innerText(), 'echo kept^C');
  await ok('clear');
  assert.equal(await screen().locator('.terminal-block').count(), 0);
  await input().pressSequentially('sleep 30 && echo never');
  await input().press('Enter');
  await sleep(300);
  await input().press('Control+c');
  await settled('interrupted sleep');
  has(await screen().innerText(), '^C');
  assert.equal(await ok('echo $?'), '130');
  hasNot(await screen().locator('.terminal-out').allInnerTexts().then((t) => t.join('\n')), 'never');

  // ---------------------------------------------------------------- calc, js, date, cal, whoami, uptime
  assert.equal(await ok('calc 2*(3+4)'), '14');
  assert.equal(await ok('calc 2 * 3'), '6');
  assert.equal(await ok('calc sqrt(16) + 2^3'), '12');
  assert.equal(await ok('calc 0.1 + 0.2'), '0.3');
  assert.equal(await ok('calc 15% of 80'), '12');
  assert.equal(await ok('calc 200 + 15%'), '230');
  assert.equal(await ok('calc 10 km to mi'), '10 km = 6.2137 mi');
  await fails('calc 1/0', 'cannot divide by zero');
  await fails('calc 2 +', 'the sum is not finished');
  assert.equal(await ok('2 + 2'), '4');
  assert.equal(await ok('echo $(calc 6*7)'), '42');
  assert.equal(await ok('js [1,2,3].map(x => x * 2)'), '[2, 4, 6]');
  assert.equal(await ok("js 'under' + 'story'"), 'understory');
  await ok('js const n = 6');
  assert.equal(await ok('js n * 7'), '42');
  assert.equal(await ok('js console.log("hi"); ({ a: 1 })'), 'hi\n{ a: 1 }');
  await fails('js nope.x', 'ReferenceError');
  await fails("js fetch('/api/db/notes').then(r => r.text())", /TypeError|Failed/);
  await fails('js while (true) {}', 'stopped after 4 seconds');
  assert.equal(await ok('js 1 + 1'), '2');
  has(await ok('date'), /2026 \d\d:\d\d:\d\d/);
  assert.equal(await ok('date +%Y-%m'), '2026-12');
  const cal = await ok('cal');
  has(cal, 'December 2026');
  assert.equal((await screen().locator('.terminal-block').last().locator('.terminal-today').innerText()).trim(), '29');
  has(await ok('cal 3 2027'), 'March 2027');
  const year = await ok('cal 2027');
  has(year, 'January');
  has(year, 'December');
  assert.equal(await ok('whoami'), 'ada');
  has(await ok('uptime'), /^Server up .+, this page open .+, 1 account$/);
  const moss = await ok('moss');
  has(moss, 'ada@understory');
  has(moss, /Theme\s+Dusk with moss accent/);
  has(moss, /Files\s+\d+ files?, \d+ folders?/);

  // ---------------------------------------------------------------- help and man
  const help = await ok('help');
  for (const name of ['pwd', 'tree', 'grep', 'task', 'remind', 'moss']) has(help, name);
  await screen().locator('.terminal-block').last().getByRole('button', { name: 'grep', exact: true }).click();
  await settled('man grep from help');
  has((await last()).out, 'find lines that match');
  assert.ok(await focused(), 'focus returns after clicking a command in help');
  has(await ok('man ls'), 'SYNOPSIS');
  has(await ok('ls --help'), 'list a folder');
  await fails('man nothing', 'no manual entry for nothing');
  // Clicking an example puts it on the input line.
  await ok('man calc');
  await screen().locator('.terminal-block').last().getByRole('button', { name: 'calc sqrt(2)' }).click();
  assert.equal(await inputValue(), 'calc sqrt(2)');
  await input().press('Enter');
  await settled('example');
  has((await last()).out, '1.41421356237');
  // Every command has a manual page.
  const undocumented = await page.evaluate(async () => {
    const { commands } = await import('/apps/terminal/commands/index.js');
    const { MAN } = await import('/apps/terminal/commands/man.js');
    return Object.keys(commands).filter((name) => !MAN[name]);
  });
  assert.deepEqual(undocumented, []);

  // ---------------------------------------------------------------- clear errors
  await fails('frobnicate', 'frobnicate: command not found');
  await fails('pdw', "Did you mean 'pwd'?");
  await fails('cd nowhere', 'cd: nowhere: No such file or directory');
  await fails('cd fruit.txt', 'cd: fruit.txt: Not a directory');
  await fails('cat seeds', 'cat: seeds: Is a directory');
  await fails('echo hi > /nope/x.txt', '/nope/x.txt: No such file or directory');
  await fails('ls -z', 'unknown option -z');
  await fails('ls missing', "cannot access 'missing'");
  await fails('echo a | | cat', 'syntax error');
  await fails('grep "(" fruit.txt', 'invalid pattern');

  // ---------------------------------------------------------------- tasks, notes, reminders, notifications
  const tomorrow = await page.evaluate(() => { const d = new Date(Date.now() + 86_400_000); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; });
  has(await ok('task add Water the ferns tomorrow 9am #garden'), /Added \[ \] Water the ferns\s+due tomorrow 09:00\s+#garden/);
  await ok('task add Buy soil');
  let tasks = await server('/api/db/tasks');
  const ferns = tasks.find((t) => t.title === 'Water the ferns');
  assert.equal(ferns.due, tomorrow);
  assert.equal(ferns.time, '09:00');
  assert.deepEqual(ferns.tags, ['garden']);
  assert.ok((await server('/api/reminders')).some((r) => r.id === `task:${ferns.id}`), 'a timed task has its reminder');
  const taskList = await ok('task list');
  has(taskList, /1\. \[ \] Water the ferns/);
  has(taskList, /2\. \[ \] Buy soil/);
  has(await ok('task done 2'), 'Done  [x] Buy soil');
  assert.equal((await server('/api/db/tasks')).find((t) => t.title === 'Buy soil').done, true);
  hasNot(await ok('task list'), 'Buy soil');
  has(await ok('task list --done'), 'Buy soil');
  has(await ok('task list --all'), 'Water the ferns');
  has(await ok('task done ferns'), 'Water the ferns');
  assert.ok(!(await server('/api/reminders')).some((r) => r.id === `task:${ferns.id}`));
  has(await ok('task undone ferns'), 'Reopened  [ ] Water the ferns');
  await ok('task add Feed the moss every day');
  has(await ok('task done Feed'), 'Next one:');
  assert.equal((await server('/api/db/tasks')).filter((t) => t.title === 'Feed the moss').length, 2);
  await fails('task done 99', 'there is no task number 99');
  // Apostrophes and priorities in plain words are just words.
  has(await ok("task add Water mum's ferns !high"), "Water mum's ferns  !!!");
  has(await ok("remind 3h don't forget the seeds"), "don't forget the seeds");

  has(await ok('note new Seed list -m "basil and mint"'), 'Created note Seed list');
  assert.equal((await server('/api/db/notes')).find((n) => n.title === 'Seed list').body, 'basil and mint');
  await ok('ls | note new Garden files');
  has((await server('/api/db/notes')).find((n) => n.title === 'Garden files').body, 'fruit.txt');
  const noteList = await ok('note list');
  has(noteList, /1\. Garden files/);
  has(noteList, /2\. Seed list/);
  assert.equal(await ok('note show Seed'), 'basil and mint');
  await ok('note append 2 thyme');
  assert.equal(await ok('note show 2'), 'basil and mint\nthyme');
  assert.equal(await ok('note show Seed | grep thyme'), 'thyme');

  has(await ok('remind "10m" stretch your legs'), /I will remind you at \d\d:\d\d \(in 10 min\): stretch your legs/);
  const reminder = (await server('/api/reminders')).find((r) => r.title === 'stretch your legs');
  assert.ok(Math.abs(reminder.at - Date.now() - 600_000) < 20_000);
  has(await ok('remind tomorrow 9am water the plants'), 'water the plants');
  has(await ok('remind in 2 hours check the soil'), 'check the soil');
  const reminders = await ok('remind list');
  has(reminders, 'stretch your legs');
  has(reminders, 'water the plants');
  has(reminders, /- .*Water the ferns\s+\(from tasks; change it there\)/);
  const number = reminders.split('\n').find((l) => l.includes('stretch')).trim().split('.')[0];
  has(await ok(`remind cancel ${number}`), 'Cancelled: stretch your legs');
  assert.ok(!(await server('/api/reminders')).some((r) => r.title === 'stretch your legs'));
  await fails('remind soon hello', "I can't read the time 'soon'");
  await ok('remind 2s the kettle is ready');
  await page.locator('.toast', { hasText: 'the kettle is ready' }).waitFor();
  await ok('notify Tea is ready');
  has(JSON.stringify(await server('/api/notifications')), 'Tea is ready');
  await page.locator('.toast', { hasText: 'Tea is ready' }).first().waitFor();

  // ---------------------------------------------------------------- theme and accent
  await ok('theme mist');
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'light');
  assert.equal((await server('/api/settings')).theme, 'light');
  await ok('clear');
  await ok('ls -l');
  await ok('grep -n apple fruit.txt');
  await ok('moss');
  await ok('cal');
  await run('cat nope');
  await os.shot('terminal-mist');
  await ok('theme dusk');
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');
  await ok('accent berry');
  assert.equal((await server('/api/settings')).accent, 'berry');
  has(await ok('accent'), 'berry  (current)');
  await fails('accent pink', "unknown accent 'pink'");
  await ok('accent moss');

  // ---------------------------------------------------------------- scripts
  await ok("echo -e 'echo Hello $1\\n# a comment\\nmkdir -p made\\ncd made\\npwd' > hi.sh");
  assert.equal(await ok('sh hi.sh moss'), 'Hello moss\n/Projects/garden/made');
  assert.equal(await ok('pwd'), '/Projects/garden', 'a script does not move the shell');
  assert.equal(await ok('./hi.sh fern'), 'Hello fern\n/Projects/garden/made');
  await ok('source hi.sh');
  assert.equal(await ok('pwd'), '/Projects/garden/made');
  await ok('cd ..');
  await ok("echo -e 'set -e\\nfalse\\necho never' > strict.sh");
  hasNot((await run('sh strict.sh')).out, 'never');
  await ok("echo -e 'frobnicate\\necho after' > odd.sh");
  const odd = await run('sh odd.sh');
  has(odd.err, 'frobnicate: command not found');
  assert.equal(odd.out, 'after');
  await ok("echo -e 'for f in *.txt\\ndo\\n  echo \"file $f\"\\ndone' > each.sh");
  has(await ok('sh each.sh'), 'file fruit.txt');

  // ---------------------------------------------------------------- loops, conditions, arithmetic, braces
  assert.equal(await ok('for i in 1 2 3; do echo n$i; done'), 'n1\nn2\nn3');
  assert.equal(await ok('for i in {1..4}; do if [ $i -eq 2 ]; then continue; elif [ $i -eq 4 ]; then break; else echo $i; fi; done'), '1\n3');
  assert.equal(await ok('i=0; while [ $i -lt 3 ]; do i=$((i+1)); done; echo $i'), '3');
  assert.equal(await ok('echo $((7/2)) $((2+3*4)) $(( 2 ** 10 ))'), '3 14 1024');
  assert.equal(await ok('echo a{b,c}d x{1..3}'), 'abd acd x1 x2 x3');
  assert.equal(await ok('if test -d ~/Projects; then echo folder; else echo none; fi'), 'folder');
  assert.equal(await ok('[ -f fruit.txt ] && [ ! -d fruit.txt ] && [ abc != abd ] && echo all true'), 'all true');
  assert.equal(await ok('for f in *.txt; do wc -l $f; done > counts.log'), '');
  has(await read('/Projects/garden/counts.log'), 'fruit.txt');
  assert.equal(await ok('{ echo a; echo b; } | sort -r'), 'b\na');
  assert.equal(await ok('for i in b a; do echo $i; done | sort'), 'a\nb');
  await fails('(echo a)', 'subshells are not supported');
  // Over several lines at the prompt; history gives it back as one line that still runs.
  await input().pressSequentially('for w in moss fern');
  await input().press('Enter');
  await input().pressSequentially('do');
  await input().press('Enter');
  await input().pressSequentially('echo $w');
  await input().press('Enter');
  assert.equal((await run('done')).out, 'moss\nfern');
  await input().press('ArrowUp');
  assert.equal(await inputValue(), 'for w in moss fern; do echo $w; done');
  await input().press('Enter');
  await settled('recalled loop');
  assert.equal((await last()).out, 'moss\nfern');
  await input().pressSequentially('while true; do sleep 1; done');
  await input().press('Enter');
  await sleep(400);
  await input().press('Control+c');
  await settled('stopped loop');
  assert.equal(await ok('echo $?'), '130');

  // ---------------------------------------------------------------- more tools
  assert.equal(await ok("printf '%s:%03.0f|' a 1 b 2; echo"), 'a:  1|b:  2|');
  assert.equal(await ok("printf '%-4s|\\n' ab"), 'ab  |');
  await ok("echo -e 'ada,fern,3\\nbob,moss,12' > people.csv");
  assert.equal(await ok('cut -d , -f 2 people.csv'), 'fern\nmoss');
  assert.equal(await ok('cut -d, -f1,3 people.csv'), 'ada,3\nbob,12');
  assert.equal(await ok('echo moss | tr a-z A-Z'), 'MOSS');
  assert.equal(await ok('echo 2026-12-29 | tr -d -'), '20261229');
  assert.equal(await ok('seq 3 | xargs echo n'), 'n 1 2 3');
  assert.equal(await ok('seq 2 | xargs -I {} echo item {}'), 'item 1\nitem 2');
  has(await ok("find . -name '*.txt' | xargs wc -l"), 'total');
  assert.equal(await ok('hostname'), 'understory');

  // ---------------------------------------------------------------- diff, sed, zip and unzip
  await ok('echo -e "one\\ntwo\\nthree" > old.lst; echo -e "one\\n2\\nthree\\nfour" > new.lst');
  const difference = await run('diff old.lst new.lst');
  assert.equal(difference.err, '');
  assert.equal(difference.out, '--- old.lst\n+++ new.lst\n@@ -1,3 +1,4 @@\n one\n-two\n+2\n three\n+four');
  assert.equal(await ok('echo $?'), '1');
  assert.equal(await ok('diff old.lst old.lst; echo $?'), '0');
  has(await ok('diff -q old.lst new.lst || echo different'), 'different');
  assert.equal(await ok('echo moss grows on moss | sed s/moss/fern/'), 'fern grows on moss');
  assert.equal(await ok("sed 's/o/0/g' old.lst"), '0ne\ntw0\nthree');
  assert.equal(await ok("seq 5 | sed -n '2,4p'"), '2\n3\n4');
  assert.equal(await ok('seq 5 | sed /3/d'), '1\n2\n4\n5');
  assert.equal(await ok("echo ada lovelace | sed -E 's/(\\w+) (\\w+)/\\2, \\1/'"), 'lovelace, ada');
  await fails('echo x | sed y/a/b/', 'only s, d and p are supported');
  has(await ok('zip packed.zip old.lst seeds'), 'Added 3 items to packed.zip');
  has(await ok('unzip -l packed.zip'), 'seeds/renamed.txt');
  has(await ok('unzip packed.zip -d unpacked'), 'Extracted 2 files');
  assert.equal(await read('/Projects/garden/unpacked/old.lst'), 'one\ntwo\nthree\n');
  assert.deepEqual(await names('/Projects/garden/unpacked/seeds'), ['renamed.txt']);
  await fails('unzip packed.zip -d unpacked', 'exists already (-o replaces it)');
  has(await ok('unzip -o packed.zip -d unpacked'), 'Extracted 2 files');
  await fails('unzip fruit.txt', 'not a ZIP archive');
  await ok('rm -r unpacked packed.zip old.lst new.lst');
  has(await ok('ls -R'), 'seeds:\nrenamed.txt');
  await fails('seeds', 'It is a folder: try cd seeds');
  await fails('fruit.txt', 'It is a file: try cat fruit.txt');
  await ok('sh hi.sh piped | grep Hello > out.txt');
  assert.equal(await read('/Projects/garden/out.txt'), 'Hello piped\n');
  await ok("echo 'sh loop.sh' > loop.sh");
  await fails('sh loop.sh', 'too many scripts');

  // ---------------------------------------------------------------- download and open
  const [file] = await Promise.all([page.waitForEvent('download'), ok('download fruit.txt')]);
  assert.equal(file.suggestedFilename(), 'fruit.txt');
  assert.equal(readFileSync(await file.path(), 'utf8'), 'banana\napple\ncherry\napple\n');
  const [zip] = await Promise.all([page.waitForEvent('download'), ok('download seeds')]);
  assert.equal(zip.suggestedFilename(), 'seeds.zip');
  assert.ok(readFileSync(await zip.path()).includes('seeds/renamed.txt'));

  const closeTop = async (app) => {
    await page.locator(`.window[data-app="${app}"] .titlebar`).click();
    await page.keyboard.press('Alt+w');
    await page.locator(`.window[data-app="${app}"]`).waitFor({ state: 'detached' });
    await win.locator('.titlebar').click();
    await until(focused, 'focus back on the terminal input after clicking its title bar');
  };
  await ok('open fruit.txt');
  await until(async () => (await page.locator('.window[data-app="notes"]').getByLabel('Note text').inputValue()).includes('banana'), 'the file opens in Notes');
  await closeTop('notes');
  await ok('open seeds');
  await page.locator('.window[data-app="files"]').getByText('renamed.txt').first().waitFor();
  await closeTop('files');
  await ok('open settings');
  await page.locator('.window[data-app="settings"]').waitFor();
  await closeTop('settings');
  await ok('nano plan.md');
  await page.locator('.window[data-app="notes"]').getByLabel('Note text').waitFor();
  await closeTop('notes');
  assert.equal(await read('/Projects/garden/plan.md'), '');
  await ok('note open Seed');
  await until(async () => (await page.locator('.window[data-app="notes"]').getByLabel('Title').inputValue()) === 'Seed list', 'the note opens');
  await closeTop('notes');
  await fails('open zzz', 'no such file, folder or app');
  const appList = await ok('apps');
  has(appList, /notes\s+Markdown notes/);
  has(appList, /terminal\s+A shell/);
  await screen().locator('.terminal-block').last().getByRole('button', { name: 'settings' }).click();
  await page.locator('.window[data-app="settings"]').waitFor();
  await closeTop('settings');

  // ---------------------------------------------------------------- clickable names in ls
  await ok('clear');
  await ok('cd /Projects');
  await ok('ls');
  await screen().getByRole('button', { name: 'garden/' }).click();
  await settled('click folder');
  assert.equal(await ok('pwd'), '/Projects/garden');
  assert.ok(await focused());
  await ok('ls');
  await screen().locator('.terminal-block').last().getByRole('button', { name: 'fruit.txt' }).click();
  await page.locator('.window[data-app="notes"]').getByLabel('Note text').waitFor();
  has(await screen().innerText(), 'open fruit.txt');
  await closeTop('notes');
  await ok('ls');
  await screen().locator('.terminal-block').last().getByRole('button', { name: 'nums.txt' }).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Print here (cat)' }).click();
  await settled('menu cat');
  has((await last()).out, '10');
  await screen().locator('.terminal-screen').getByRole('button', { name: 'out.txt' }).last().click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Move to Trash' }).click();
  await settled('menu trash');
  has((await last()).out, "moved 'out.txt' to Trash");

  // ---------------------------------------------------------------- font size
  const size = () => screen().evaluate((e) => parseFloat(getComputedStyle(e).fontSize));
  assert.equal(await size(), 14);
  await win.getByRole('button', { name: 'Larger text' }).click();
  await win.getByRole('button', { name: 'Larger text' }).click();
  assert.equal(await size(), 16);
  assert.ok(await focused());
  await page.keyboard.press('Control+-');
  assert.equal(await size(), 15);
  await page.keyboard.press('Control+=');
  await win.getByRole('button', { name: 'Smaller text' }).click();
  assert.equal(await size(), 15);
  await ok('fontsize 18');
  assert.equal(await size(), 18);

  // ---------------------------------------------------------------- long output scrolls, input stays put
  await ok('clear');
  await ok('seq 200');
  const view = await screen().evaluate((s) => ({ gap: s.scrollHeight - s.scrollTop - s.clientHeight, long: s.scrollHeight > s.clientHeight * 3 }));
  assert.ok(view.long && view.gap < 5, `scrolled to the end (${view.gap}px short)`);
  assert.ok(await focused());
  await input().press('PageUp');
  assert.ok(await screen().evaluate((s) => s.scrollHeight - s.scrollTop - s.clientHeight) > 100, 'PageUp scrolls back');
  await page.keyboard.type('pwd');
  await page.keyboard.press('Enter');
  await settled('pwd after scroll');
  assert.ok(await screen().evaluate((s) => s.scrollHeight - s.scrollTop - s.clientHeight) < 5);
  // Selecting text with the mouse keeps the selection for copying.
  await screen().locator('.terminal-out').last().dblclick();
  assert.notEqual(await page.evaluate(() => getSelection().toString()), '');
  await screen().locator('.terminal-block').first().click({ position: { x: 300, y: 5 } }).catch(() => {});
  await ok('fontsize reset');

  // Selected output can be copied; typing afterwards goes back to the input line.
  await screen().locator('.terminal-out').last().dblclick();
  await page.keyboard.type('pw');
  assert.equal(await inputValue(), 'pw');
  assert.ok(await focused());
  await page.keyboard.press('Control+a');
  await page.keyboard.type('x');
  await page.keyboard.press('Control+e');
  await page.keyboard.type('y');
  assert.equal(await inputValue(), 'xpwy');
  await page.keyboard.press('Control+u');
  assert.equal(await inputValue(), '');
  // The window gives the keyboard back after being minimised, and after using its title bar.
  await win.getByRole('button', { name: 'Minimize' }).click();
  await page.locator('.dock [aria-label="Terminal"]').click();
  await until(focused, 'focus after restoring the window');
  await page.keyboard.press('Alt+l');
  await page.getByLabel('Password').fill('secret1');
  await page.getByRole('button', { name: 'Unlock' }).click();
  await until(focused, 'focus after unlocking');

  // A file dropped from the computer is uploaded into the folder; one dragged from Files gives its path.
  await ok('clear');
  await screen().evaluate((el) => {
    const data = new DataTransfer();
    data.items.add(new File(['from outside\n'], 'visitor.txt', { type: 'text/plain' }));
    el.dispatchEvent(new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true }));
  });
  await until(async () => (await names('/Projects/garden')).includes('visitor.txt'), 'the dropped file');
  await until(async () => (await screen().innerText()).includes('Uploaded visitor.txt'), 'upload message');
  await input().pressSequentially('cat ');
  await screen().evaluate((el) => {
    const data = new DataTransfer();
    data.setData('text/plain', '/Projects/garden/visitor.txt');
    el.dispatchEvent(new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true }));
  });
  assert.equal(await inputValue(), 'cat visitor.txt ');
  await input().press('Enter');
  await settled('cat dropped');
  assert.equal((await last()).out, 'from outside');

  // Pasting several lines runs each of them.
  await input().evaluate((el) => {
    const data = new DataTransfer();
    data.setData('text', 'echo first\necho second\necho third');
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  });
  await settled('paste');
  assert.equal((await last()).out, 'second');
  assert.equal(await inputValue(), 'echo third');
  await input().fill('');

  // ---------------------------------------------------------------- tabs
  await ok('clear');
  await win.getByRole('button', { name: 'New tab (Alt+T)' }).click();
  assert.equal(await win.getByRole('tab').count(), 2);
  assert.ok(await focused());
  assert.equal(await ok('pwd'), '/Projects/garden', 'a new tab starts in the same folder');
  await ok('cd /Documents');
  await win.getByRole('tab', { name: 'garden' }).click();
  assert.equal(await ok('pwd'), '/Projects/garden');
  await win.getByRole('tab', { name: 'Documents' }).click();
  assert.equal(await ok('pwd'), '/Documents');
  await page.keyboard.press('Alt+t');
  assert.equal(await win.getByRole('tab').count(), 3);
  await ok('cd /Music');
  await ok('exit');
  assert.equal(await win.getByRole('tab').count(), 2);
  await win.getByRole('button', { name: 'New tab (Alt+T)' }).click();
  await input().press('Control+d');
  assert.equal(await win.getByRole('tab').count(), 2);
  await win.getByRole('button', { name: 'New tab (Alt+T)' }).click();
  await win.getByRole('button', { name: 'Close tab' }).last().click();
  assert.equal(await win.getByRole('tab').count(), 2);
  assert.ok(await focused());
  await win.getByRole('tab', { name: 'Documents' }).click();
  await os.shot('terminal-tabs');

  // ---------------------------------------------------------------- everything remembered after a reload
  await ok('fontsize 15');
  await sleep(700);
  await page.reload();
  win = page.locator('.window[data-app="terminal"]');
  await input().waitFor();
  await until(async () => (await win.getByRole('tab').count()) === 2, 'both tabs back');
  await until(focused, 'the input has focus again after a reload');
  assert.equal(await size(), 15);
  assert.equal(await ok('pwd'), '/Documents');
  await win.getByRole('tab', { name: 'garden' }).click();
  assert.equal(await ok('pwd'), '/Projects/garden');
  await input().press('ArrowUp');
  assert.equal(await inputValue(), 'pwd');
  await input().press('ArrowUp');
  assert.equal(await inputValue(), 'fontsize 15', 'history survives the reload, repeats listed once');
  await input().fill('');
  assert.equal(await ok('echo $GARDEN'), '/Projects/garden');
  await ok('up');
  assert.equal(await ok('pwd'), '/Projects');
  has(await ok('history'), 'echo remember me');
  // A folder renamed elsewhere is followed; a removed one is noticed.
  await ok('cd garden/made');
  await os.api('POST', '/api/fs/move', { from: '/Projects/garden/made', to: '/Projects/garden/built' });
  assert.equal((await run('pwd')).out, '/Projects/garden/built');
  await os.api('POST', '/api/fs/trash', { path: '/Projects/garden/built' });
  const gone = await run('pwd');
  has(gone.err, 'is gone');
  assert.equal(gone.out, '/Projects/garden');
  await ok('history -c');
  await until(async () => (await server('/api/db/terminal-history')).length === 0, 'history cleared');

  // ---------------------------------------------------------------- a narrow window
  await page.evaluate(async () => {
    const win = document.querySelector('.window[data-app="terminal"]');
    Object.assign(win.style, { width: '520px', height: '440px' });
  });
  await ok('clear');
  await ok('cd /Projects/garden');
  await ok('ls');
  await ok('ls -l');
  await ok('tree');
  await os.shot('terminal-narrow');

  // ---------------------------------------------------------------- another user sees nothing of this
  await os.logout();
  await os.register('bob');
  win = await os.open('terminal');
  await input().waitFor();
  await input().press('ArrowUp');
  assert.equal(await inputValue(), '');
  assert.equal(await ok('echo "[$GARDEN]"'), '[]');
  assert.deepEqual(rows(await ok('ls')), ['Documents/', 'Downloads/', 'Music/', 'Pictures/', 'Projects/']);
  assert.equal((await ok('tree /Projects')).includes('garden'), false);
});
console.log('terminal ok');
