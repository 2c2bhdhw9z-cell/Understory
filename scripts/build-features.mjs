/** Assembles FEATURES.md from features/*.md. Each file holds "## Name" sections with "- feature: how to try it" lines. */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = path.join(root, 'features');
const first = ['system.md', 'desktop.md', 'files.md', 'notes.md', 'tasks.md', 'calendar.md'];
const rank = (f) => (first.includes(f) ? first.indexOf(f) : first.length);
const files = readdirSync(dir).filter((f) => f.endsWith('.md')).sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));

let count = 0;
let sections = 0;
const body = files.map((f) => {
  const text = readFileSync(path.join(dir, f), 'utf8').trim();
  count += (text.match(/^- /gm) || []).length;
  sections += (text.match(/^## /gm) || []).length;
  return text;
}).filter(Boolean).join('\n\n');

writeFileSync(path.join(root, 'FEATURES.md'), `# Understory: features\n\nStart with \`./start.sh\`, open http://127.0.0.1:8080/ and create an account (or use **Explore with the demo account**).\nEvery line was tried in a real browser by someone other than its builder. ${count} features in ${sections} sections.\n\n${body}\n`);
console.log(`FEATURES.md: ${count} features in ${sections} sections`);
