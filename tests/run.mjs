/** Runs every tests/**\/*.test.mjs, a few at a time. Usage: node tests/run.mjs [name filter] */
import { readdirSync } from 'node:fs';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.dirname(fileURLToPath(import.meta.url));
const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : e.name.endsWith('.test.mjs') ? [path.join(d, e.name)] : []));
const files = walk(dir).filter((f) => !process.argv[2] || f.includes(process.argv[2]));
const failed = [];

async function run(file) {
  const started = Date.now();
  const child = spawn(process.execPath, [file], { cwd: path.join(dir, '..'), stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  child.stdout.on('data', (d) => { out += d; });
  child.stderr.on('data', (d) => { out += d; });
  const timer = setTimeout(() => child.kill('SIGKILL'), 240_000);
  const code = await new Promise((r) => child.on('close', r));
  clearTimeout(timer);
  const name = path.relative(dir, file);
  console.log(`${code === 0 ? 'ok  ' : 'FAIL'} ${name} (${((Date.now() - started) / 1000).toFixed(1)}s)`);
  if (code !== 0) failed.push({ name, out: out.slice(-1800) });
}

const queue = [...files];
await Promise.all(Array.from({ length: 4 }, async () => { while (queue.length) await run(queue.shift()); }));
for (const f of failed) console.log(`\n--- ${f.name}\n${f.out}`);
console.log(`\n${files.length - failed.length}/${files.length} test files passed`);
process.exit(failed.length ? 1 : 0);
