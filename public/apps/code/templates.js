// Starter projects. Each one is small, complete and works as soon as it is created.
import { html, useState, Button, Icon, cls } from '@os/ui';
import { ROOT } from './tree.js';

const page = (title, body) => `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>${title}</title>
  <link rel="stylesheet" href="style.css">
</head>
<body>
${body}
  <script src="app.js"></script>
</body>
</html>
`;

export const TEMPLATES = [
  {
    id: 'web', name: 'Web page', icon: 'globe', hint: 'HTML, CSS and a button that counts', folder: 'web-page', main: 'index.html', show: 'preview',
    files: {
      'index.html': page('My page', `  <main>
    <h1>Hello from the understory</h1>
    <p>Edit <code>index.html</code>, <code>style.css</code> or <code>app.js</code>. The preview follows.</p>
    <button id="count">Clicked 0 times</button>
  </main>`),
      'style.css': `body {
  margin: 0;
  min-height: 100vh;
  display: grid;
  place-items: center;
  font-family: system-ui, sans-serif;
  background: #14251c;
  color: #eaf3e4;
}

main {
  text-align: center;
  padding: 24px;
}

button {
  font: inherit;
  padding: 10px 18px;
  border: 0;
  border-radius: 999px;
  background: #8cc474;
  color: #10200f;
  cursor: pointer;
}
`,
      'app.js': `const button = document.querySelector('#count');
let clicks = 0;

button.addEventListener('click', () => {
  clicks += 1;
  button.textContent = \`Clicked \${clicks} \${clicks === 1 ? 'time' : 'times'}\`;
  console.log('clicks:', clicks);
});
`,
    },
  },
  {
    id: 'canvas', name: 'Fireflies', icon: 'sparkles', hint: 'A canvas animation: click to add more', folder: 'fireflies', main: 'index.html', show: 'preview',
    files: {
      'index.html': page('Fireflies', `  <canvas aria-label="Fireflies"></canvas>
  <p>Click anywhere to let another firefly out.</p>`),
      'style.css': `html, body {
  margin: 0;
  height: 100%;
  overflow: hidden;
  background: #0b1410;
  color: #cfe0c8;
  font: 14px system-ui, sans-serif;
}

canvas {
  display: block;
  width: 100%;
  height: 100%;
}

p {
  position: fixed;
  left: 12px;
  bottom: 4px;
}
`,
      'app.js': `const canvas = document.querySelector('canvas');
const ink = canvas.getContext('2d');
const flies = [];

function add(x, y) {
  flies.push({ x, y, angle: Math.random() * 6.28, speed: 0.3 + Math.random(), glow: Math.random() * 6.28 });
}

function resize() {
  canvas.width = innerWidth;
  canvas.height = innerHeight;
}

function frame() {
  ink.fillStyle = 'rgba(11, 20, 16, 0.25)';
  ink.fillRect(0, 0, canvas.width, canvas.height);
  for (const fly of flies) {
    fly.angle += (Math.random() - 0.5) * 0.4;
    fly.x = (fly.x + Math.cos(fly.angle) * fly.speed + canvas.width) % canvas.width;
    fly.y = (fly.y + Math.sin(fly.angle) * fly.speed + canvas.height) % canvas.height;
    fly.glow += 0.05;
    ink.beginPath();
    ink.arc(fly.x, fly.y, 2 + Math.sin(fly.glow), 0, 6.28);
    ink.fillStyle = \`rgba(255, 224, 120, \${0.6 + 0.4 * Math.sin(fly.glow)})\`;
    ink.fill();
  }
  requestAnimationFrame(frame);
}

resize();
addEventListener('resize', resize);
addEventListener('click', (event) => add(event.clientX, event.clientY));
for (let i = 0; i < 40; i++) add(Math.random() * innerWidth, Math.random() * innerHeight);
frame();
`,
    },
  },
  {
    id: 'todo', name: 'To-do app', icon: 'list-checks', hint: 'Add, tick and remove items', folder: 'todo-app', main: 'index.html', show: 'preview',
    files: {
      'index.html': page('To-do', `  <h1>To-do</h1>
  <form>
    <input aria-label="New item" placeholder="What needs doing?" required>
    <button>Add</button>
  </form>
  <ul></ul>`),
      'style.css': `body {
  font-family: system-ui, sans-serif;
  max-width: 420px;
  margin: 24px auto;
  padding: 0 16px;
}

form {
  display: flex;
  gap: 8px;
}

input[aria-label] {
  flex: 1;
  padding: 8px;
}

li {
  display: flex;
  gap: 8px;
  align-items: center;
  padding: 6px 0;
}

li.done span {
  text-decoration: line-through;
  color: #888;
}

li button {
  margin-left: auto;
}
`,
      'app.js': `const form = document.querySelector('form');
const input = form.querySelector('input');
const list = document.querySelector('ul');

function add(text) {
  const item = document.createElement('li');
  const box = document.createElement('input');
  const label = document.createElement('span');
  const remove = document.createElement('button');
  box.type = 'checkbox';
  box.addEventListener('change', () => item.classList.toggle('done', box.checked));
  label.textContent = text;
  remove.textContent = 'Remove';
  remove.addEventListener('click', () => item.remove());
  item.append(box, label, remove);
  list.append(item);
}

form.addEventListener('submit', (event) => {
  event.preventDefault();
  add(input.value.trim());
  input.value = '';
});

add('Water the ferns');
`,
    },
  },
  {
    id: 'script', name: 'JavaScript program', icon: 'terminal', hint: 'Two modules and console output, ready to Run', folder: 'js-program', main: 'main.js', show: 'run',
    files: {
      'main.js': `import { fibonacci, isPrime } from './lib.js';

const numbers = fibonacci(12);
console.log('Fibonacci:', numbers);
console.log('Primes among them:', numbers.filter(isPrime));

console.table(numbers.slice(5, 9).map((n) => ({ n, squared: n * n })));

setTimeout(() => console.info('Done after half a second.'), 500);
`,
      'lib.js': `export function fibonacci(count) {
  const out = [0, 1];
  while (out.length < count) out.push(out.at(-1) + out.at(-2));
  return out.slice(0, count);
}

export function isPrime(n) {
  if (n < 2) return false;
  for (let d = 2; d * d <= n; d++) {
    if (n % d === 0) return false;
  }
  return true;
}
`,
    },
  },
  {
    id: 'markdown', name: 'Markdown document', icon: 'book-open', hint: 'A README with a live preview', folder: 'document', main: 'README.md', show: 'preview',
    files: {
      'README.md': `# My project

A short description of what this is for.

## To do

- [x] Start the document
- [ ] Write the rest

| Part | State |
|------|-------|
| Idea | done  |
| Code | next  |

\`\`\`js
console.log('Hello');
\`\`\`
`,
    },
  },
  {
    id: 'python', name: 'Python script', icon: 'code', hint: 'For writing and reading (Python does not run here)', folder: 'python-script', main: 'main.py', show: null,
    files: {
      'main.py': `from dataclasses import dataclass


@dataclass
class Plant:
    name: str
    height_cm: float

    def grow(self, days: int) -> None:
        self.height_cm += 0.4 * days


def main():
    fern = Plant("fern", 12.0)
    fern.grow(30)
    print(f"{fern.name}: {fern.height_cm:.1f} cm")


if __name__ == "__main__":
    main()
`,
    },
  },
];

function Chooser({ close }) {
  const [picked, setPicked] = useState(TEMPLATES[0]);
  const [name, setName] = useState('');
  const submit = (e) => { e.preventDefault(); close({ template: picked, name: name.trim() || picked.folder }); };
  return html`<form class="col" onSubmit=${submit}>
    <h3>New project</h3>
    <div class="code-templates" role="listbox" aria-label="Templates">
      ${TEMPLATES.map((t) => html`<button type="button" role="option" key=${t.id} aria-selected=${picked === t} class=${cls('code-template', picked === t && 'on')}
        onClick=${() => setPicked(t)} onDblClick=${() => close({ template: t, name: name.trim() || t.folder })}>
        <${Icon} name=${t.icon} size=${18} /><span><strong>${t.name}</strong><br /><span class="muted small">${t.hint}</span></span></button>`)}
    </div>
    <label class="col">Folder name<input class="input" value=${name} placeholder=${picked.folder} onInput=${(e) => setName(e.target.value)} /></label>
    <div class="actions"><${Button} onClick=${() => close(null)}>Cancel<//><button class="btn btn-primary">Create project</button></div>
  </form>`;
}

/** Asks for a template, writes its files into a new folder of /Projects and says which one to open. */
export async function chooseTemplate(ctx) {
  const choice = await ctx.modal(({ close }) => html`<${Chooser} close=${close} />`, { wide: true });
  if (!choice) return null;
  const { template, name } = choice;
  if (/[\\/]/.test(name) || name === '.' || name === '..') { ctx.toast('A folder name cannot contain slashes.'); return null; }
  try {
    let folder = `${ROOT}/${name}`;
    for (let n = 2; await ctx.fs.exists(folder); n++) folder = `${ROOT}/${name}-${n}`;
    await ctx.fs.mkdir(folder);
    for (const [file, text] of Object.entries(template.files)) await ctx.fs.write(`${folder}/${file}`, text);
    return { folder, main: `${folder}/${template.main}`, show: template.show };
  } catch (e) {
    ctx.toast(`Could not create the project: ${e.message}`);
    return null;
  }
}
