/** The demo's documents, in each app's own file format. `t` supplies dates relative to the day of seeding. */

const json = (value) => JSON.stringify(value, null, 1);

export const SPECIES = [
  // name, latin, number, cost each, guard each, where
  ['Sessile oak', 'Quercus petraea', 30, 1.85, 1.4, 'Glade, north side'],
  ['Hazel', 'Corylus avellana', 60, 1.2, 1.4, 'Coppice gaps'],
  ['Hawthorn', 'Crataegus monogyna', 40, 0.75, 0.35, 'Lane hedge'],
  ['Blackthorn', 'Prunus spinosa', 30, 0.75, 0.35, 'Lane hedge'],
  ['Rowan', 'Sorbus aucuparia', 20, 1.6, 1.4, 'Glade edge'],
  ['Alder', 'Alnus glutinosa', 25, 1.1, 1.4, 'Brook bank'],
  ['Goat willow', 'Salix caprea', 15, 0.9, 1.4, 'Wet corner'],
  ['Silver birch', 'Betula pendula', 20, 1.15, 1.4, 'Glade'],
];

export const speciesCsv = () => ['Species,Latin name,Number,Cost each,Where',
  ...SPECIES.map(([name, latin, n, cost, , where]) => `${name},${latin},${n},${cost.toFixed(2)},"${where}"`)].join('\n') + '\n';

/** `months` = names of the last six months, oldest first. `numbers` may trail the real plan (an earlier draft). */
export function plantingSheet(months, numbers = SPECIES.map((s) => s[2])) {
  const head = { b: true, bg: '#cfe6c4' };
  const total = { b: true, bg: '#eef2e6' };
  const grid = (rows, style) => {
    const cells = {};
    rows.forEach((row, r) => row.forEach((value, c) => {
      const s = style(r, c, rows.length);
      if (value !== '') cells[String.fromCharCode(65 + c) + (r + 1)] = s ? { v: String(value), s } : { v: String(value) };
    }));
    return cells;
  };
  const sheet = (id, name, cells, cols, chart) => ({ id, name, cells, cols, rows: 100, ncols: 26, charts: chart ? [chart] : [] });

  const n = SPECIES.length + 1; // last species row
  const planting = [
    ['Species', 'Number', 'Cost each', 'Trees', 'Guard each', 'Guards', 'Total', 'Where'],
    ...SPECIES.map(([name, , , cost, guard, where], i) => {
      const r = i + 2;
      return [name, numbers[i], cost, `=B${r}*C${r}`, guard, `=B${r}*E${r}`, `=D${r}+F${r}`, where];
    }),
    ['Total', `=SUM(B2:B${n})`, '', `=SUM(D2:D${n})`, '', `=SUM(F2:F${n})`, `=SUM(G2:G${n})`, ''],
  ];
  const planned = grid(planting, (r, c, len) => {
    if (r === 0) return c > 0 && c < 7 ? { ...head, al: 'right' } : head;
    const money = c >= 2 && c <= 6;
    if (r === len - 1) return money ? { ...total, fmt: 'currency' } : total;
    return money ? { fmt: 'currency' } : null;
  });

  const survival = [['Species', 'Planted', 'Alive now', 'Survival'],
    ...[['Hazel', 40, 37], ['Hawthorn', 50, 46], ['Alder', 15, 14], ['Rowan', 10, 8], ['Sessile oak', 10, 7]].map(([name, p, a], i) => [name, p, a, `=C${i + 2}/B${i + 2}`]),
    ['Total', '=SUM(B2:B6)', '=SUM(C2:C6)', '=C7/B7'],
  ];
  const alive = grid(survival, (r, c, len) => {
    if (r === 0) return c ? { ...head, al: 'right' } : head;
    if (r === len - 1) return c === 3 ? { ...total, fmt: 'percent' } : total;
    return c === 3 ? { fmt: 'percent' } : null;
  });

  const brook = [['Month', 'Rain (mm)', 'Brook depth (cm)'], ...months.map((m, i) => [m, [58, 71, 94, 118, 132, 126][i], [14, 17, 23, 31, 36, 34][i]]), ['Average', '=ROUND(AVERAGE(B2:B7),0)', '=ROUND(AVERAGE(C2:C7),0)']];
  const water = grid(brook, (r, c, len) => (r === 0 ? (c ? { ...head, al: 'right' } : head) : r === len - 1 ? total : null));

  return json({
    app: 'sheets', version: 1, active: 'plan', sheets: [
      sheet('plan', 'This winter', planned, { 0: 140, 1: 84, 2: 94, 3: 94, 4: 96, 5: 94, 6: 94, 7: 160 }, { id: 'trees', type: 'bar', title: 'Trees to plant', range: { r1: 0, c1: 0, r2: n - 1, c2: 1 }, x: 24, y: 290, w: 640, h: 250 }),
      sheet('alive', 'Survival', alive, { 0: 140 }, { id: 'alive', type: 'bar', title: 'Last winter’s trial planting', range: { r1: 0, c1: 0, r2: 5, c2: 2 }, x: 24, y: 210, w: 560, h: 250 }),
      sheet('brook', 'Brook', water, { 0: 120, 1: 110, 2: 140 }, { id: 'brook', type: 'line', title: 'Rainfall and brook depth', range: { r1: 0, c1: 0, r2: 6, c2: 2 }, x: 24, y: 236, w: 560, h: 260 }),
    ],
  });
}

export function talkDeck(t) {
  let n = 0;
  const slide = (layout, values) => ({
    id: `demo${++n}`, layout, fit: 'cover', reveal: false, skip: false, center: false, size: 0,
    title: '', subtitle: '', body: '', body2: '', head1: '', head2: '', image: '', caption: '', quote: '', author: '', number: '', kicker: '', notes: '', transition: '', ...values,
  });
  return json({
    kind: 'understory-deck', version: 1, theme: 'moss', transition: 'fade', numbers: true, slides: [
      slide('title', { title: 'Willow Brook Wood', subtitle: 'Bringing a neglected wood back · a talk at the village hall', notes: 'Thank June for the old photographs before starting.' }),
      slide('image', { title: 'Where it is', image: '/Pictures/Wood-map.svg', fit: 'contain', caption: 'Three and a half acres between the lane and the brook' }),
      slide('bullets', { title: 'What we found', body: 'Bramble where the glade used to be\nHazel not cut for twenty years\nAsh dieback along the top bank\nOne oak about 300 years old', reveal: true, notes: 'Keep it hopeful: the oak and the brook are the good news.' }),
      slide('image', { title: 'The Grandmother oak', image: '/Pictures/Grandmother-oak.png', caption: '4.9 m around. Tawny owls in the hollow limb.' }),
      slide('number', { number: '240', title: 'native trees going in this winter', subtitle: 'Oak, hazel, hawthorn, blackthorn, rowan, alder, willow and birch' }),
      slide('columns', { title: 'The plan', head1: 'This winter', body: 'Plant and guard 240 trees\nCoppice coupe B\nFell the dead ash by the path', head2: 'Next year', body2: 'Restore the pond\nPrune the old orchard\nNest and bat boxes' }),
      slide('quote', { quote: 'The bluebells came right down to the water. You could smell them from the lane.', author: 'June Calloway, remembering 1962' }),
      slide('title', { title: 'Come and dig', subtitle: `Work parties every Saturday at 10:00 · next one ${t.pretty(t.day(t.next(6)))}`, notes: 'Pass round the sign-up sheet.' }),
    ],
  });
}

export function grantPage(t, mapDataUrl, { draft = false } = {}) {
  const body = [
    '<h1>Willow Brook Wood: restoration plan</h1>',
    '<p><em>Application for a small woodland restoration grant</em></p>',
    '<h2>Summary</h2>',
    '<p>Willow Brook Wood is <strong>3.5 acres</strong> of old broadleaved woodland beside a small stream. It has not been managed for about twenty years. We will restore its structure, replace the ash lost to dieback and open it to volunteers from the village.</p>',
    ...(draft ? ['<p>Still to write: costs, timetable and a map.</p>'] : [
      `<p><img src="${mapDataUrl}" alt="Map of Willow Brook Wood"></p>`,
      '<h2>What we will do</h2>',
      '<ul class="checklist"><li data-checked="true">Survey the ash and mark hazards</li><li data-checked="true">Clear bramble from the glade</li><li data-checked="false">Plant 240 native trees with guards</li><li data-checked="false">Coppice the second hazel coupe</li><li data-checked="false">Repair the two leaky dams on the brook</li></ul>',
      '<h2>Costs</h2>',
      '<table><tbody><tr><th>Item</th><th>Amount</th></tr><tr><td>Bare-root trees (240)</td><td>$276.75</td></tr><tr><td>Guards and stakes</td><td>$230.00</td></tr><tr><td>Tree surgeon, two days</td><td>$640.00</td></tr><tr><td>Tools and safety kit</td><td>$180.00</td></tr><tr><td><strong>Total requested</strong></td><td><strong>$1,326.75</strong></td></tr></tbody></table>',
      '<h2>Who benefits</h2>',
      '<p>The wood is crossed by a public footpath. Work parties meet every Saturday, and the primary school has asked to visit in spring. Tawny owls, treecreepers and at least one badger family already live here.</p>',
      '<blockquote><p>“The bluebells came right down to the water. You could smell them from the lane.” — June Calloway, whose father looked after the wood until 1978</p></blockquote>',
      `<p>Prepared ${t.pretty(t.day(-1))}. To be sent by ${t.pretty(t.day(7))}.</p>`,
    ]),
  ].join('');
  return `<article class="w-doc" data-font="Fraunces" data-size="11" data-goal="400">${body}</article>`;
}

export function willowSong() {
  const notes = (list) => list.map(([step, midi, len]) => ({ step, midi, len }));
  const drums = (extra = {}) => ({ kick: [0, 8], snare: [], hat: [2, 6, 10, 14], openhat: [], clap: [], tom: [], wood: [4, 12], shaker: [1, 3, 5, 7, 9, 11, 13, 15], ...extra });
  const A = { steps: 16, drums: drums(), notes: notes([[0, 69, 2], [3, 72, 2], [6, 76, 2], [8, 74, 3], [12, 72, 2], [14, 69, 2]]), levels: {} };
  const B = { steps: 16, drums: drums({ clap: [4, 12], tom: [15] }), notes: notes([[0, 65, 2], [3, 69, 2], [6, 72, 2], [8, 71, 4], [12, 67, 4]]), levels: {} };
  return json({
    format: 'understory.song', version: 1, name: 'Willow Brook', tempo: 88, swing: 0.14, volume: 0.85, root: 9, scale: 'minor', lock: true, preset: 'Fern Pluck',
    patterns: { A, B }, arrangement: ['A', 'A', 'B', 'A', 'B', 'A'], ambience: { on: true, rain: 0.15, birds: 0.5, wind: 0.2 },
  });
}

export const youngTrees = `# Caring for young trees

*Notes gathered for Saturday volunteers. Select a sentence to highlight it.*

## Before planting

Bare-root trees are asleep, not dead. They survive the move because they are dormant, and they stay that way only while their roots are cool and damp. Keep them in the bag until the hole is ready. If planting has to wait, heel them in: a shallow trench, roots covered with soil, firmed with a boot.

Never plant into waterlogged or frozen ground. A frosty morning that thaws by ten is fine; wait for it.

## Slit planting

For small whips, push the spade in and lever it forward to open a slit. Sweep the roots in so they hang downwards, not bent back up on themselves. Lift the tree until the old soil mark sits level with the ground, then close the slit with your heel. Tug the top gently. If it comes up, it was not firm enough.

## Guards and weeds

A guard is there for the first five years. Fit it upright, push the stake in on the windward side, and leave the tie loose enough for the stem to thicken. Grass is a greater enemy than it looks: it drinks the spring rain before the tree can. Keep a circle one metre across clear, with mulch if there is any to hand.

## The first summer

Walk the rows after every gale and in every dry spell. Straighten leaning guards, firm loose stems, and water the ones on the dry bank if the leaves curl. Expect to lose a few. A planting where nine in ten come through has gone well, and the gaps can be filled the following winter.

## Staying safe

Gloves for blackthorn, always: a broken thorn under the skin can turn nasty. Carry billhooks and saws with the blade covered. Nobody works under a dead ash.
`;

const plannerHtml = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>Sapling planner</title>
  <link rel="stylesheet" href="style.css">
</head>
<body>
  <h1>Sapling planner</h1>
  <p>Pick a tree, then click in the glade to plant it. Each kind needs its own room.</p>
  <div id="kinds" role="group" aria-label="Kind of tree"></div>
  <canvas id="glade" width="720" height="360" aria-label="The glade, 24 by 12 metres"></canvas>
  <p id="message" role="status">The glade is empty.</p>
  <button id="fill">Fill the gaps</button>
  <button id="undo">Undo</button>
  <button id="clear">Clear</button>
  <script src="planner.js"></script>
</body>
</html>
`;

const plannerCss = `body { font: 15px/1.5 system-ui, sans-serif; background: #f3f1e4; color: #223326; max-width: 760px; margin: 24px auto; padding: 0 16px; }
h1 { font-family: Georgia, serif; margin-bottom: 0; }
canvas { display: block; width: 100%; background: #cfdcab; border: 2px solid #6b7f52; border-radius: 12px; cursor: crosshair; margin: 12px 0; }
button { font: inherit; padding: 6px 14px; margin: 0 6px 6px 0; border: 1px solid #6b7f52; border-radius: 99px; background: #fffdf2; color: inherit; cursor: pointer; }
button[aria-pressed="true"] { background: #3f6b3a; color: #fff; }
`;

const plannerJs = `// Plan where the saplings go. 30 pixels on the screen are one metre on the ground.
const kinds = [
  { name: 'Oak', room: 3, colour: '#2f5d2a', price: 1.85 },
  { name: 'Hazel', room: 1.5, colour: '#8a9a2f', price: 1.2 },
  { name: 'Rowan', room: 2.5, colour: '#b4542c', price: 1.6 },
  { name: 'Alder', room: 2, colour: '#2f6d70', price: 1.1 },
];
const SCALE = 30;
const canvas = document.getElementById('glade');
const pen = canvas.getContext('2d');
const message = document.getElementById('message');
let kind = kinds[0];
let trees = [];

/** The first tree that would be crowded by a new one at (x, y), or undefined. */
function crowded(x, y, wanted) {
  return trees.find((t) => Math.hypot(t.x - x, t.y - y) < Math.max(t.kind.room, wanted.room) * SCALE * 0.75);
}

function draw() {
  pen.clearRect(0, 0, canvas.width, canvas.height);
  pen.strokeStyle = '#6fa9c4';
  pen.lineWidth = 22;
  pen.beginPath();
  pen.moveTo(690, 0);
  pen.bezierCurveTo(640, 120, 730, 230, 660, 360);
  pen.stroke();
  for (const t of trees) {
    pen.fillStyle = t.kind.colour + '33';
    pen.beginPath();
    pen.arc(t.x, t.y, (t.kind.room * SCALE) / 2, 0, Math.PI * 2);
    pen.fill();
    pen.fillStyle = t.kind.colour;
    pen.beginPath();
    pen.arc(t.x, t.y, 7, 0, Math.PI * 2);
    pen.fill();
  }
}

function report(text) {
  const cost = trees.reduce((sum, t) => sum + t.kind.price, 0);
  const counts = kinds.map((k) => trees.filter((t) => t.kind === k).length + ' ' + k.name.toLowerCase()).join(', ');
  message.textContent = (text ? text + ' ' : '') + trees.length + ' planted (' + counts + '), about $' + cost.toFixed(2) + '.';
}

function plant(x, y) {
  const near = crowded(x, y, kind);
  if (near) return report('Too close to the ' + near.kind.name.toLowerCase() + '.');
  trees.push({ x, y, kind });
  draw();
  report('');
}

canvas.addEventListener('click', (event) => {
  const box = canvas.getBoundingClientRect();
  plant(((event.clientX - box.left) * canvas.width) / box.width, ((event.clientY - box.top) * canvas.height) / box.height);
});

const bar = document.getElementById('kinds');
for (const k of kinds) {
  const button = document.createElement('button');
  button.textContent = k.name + ' (' + k.room + ' m)';
  button.setAttribute('aria-pressed', k === kind);
  button.onclick = () => {
    kind = k;
    for (const other of bar.children) other.setAttribute('aria-pressed', other === button);
  };
  bar.append(button);
}

document.getElementById('fill').onclick = () => {
  for (let i = 0; i < 600; i++) {
    const x = 30 + Math.random() * 590;
    const y = 30 + Math.random() * 300;
    if (!crowded(x, y, kind)) trees.push({ x, y, kind });
  }
  draw();
  report('Filled with ' + kind.name.toLowerCase() + '.');
};
document.getElementById('undo').onclick = () => { trees.pop(); draw(); report(''); };
document.getElementById('clear').onclick = () => { trees = []; draw(); report(''); };

// Start with the three oaks already marked out with canes.
for (const [x, y] of [[120, 90], [300, 220], [500, 100]]) trees.push({ x, y, kind: kinds[0] });
draw();
report('Three oaks are marked out.');
`;

const brookLog = `// Weekly brook readings from the gauge post, in centimetres. Press Run to see them drawn.
const readings = [
  ['Mon', 24], ['Tue', 27], ['Wed', 41], ['Thu', 38], ['Fri', 33], ['Sat', 29], ['Sun', 26],
];

const average = readings.reduce((sum, [, cm]) => sum + cm, 0) / readings.length;
const highest = readings.reduce((best, row) => (row[1] > best[1] ? row : best));

for (const [day, cm] of readings) console.log(day, '█'.repeat(Math.round(cm / 2)), cm + ' cm');
console.log('Average depth: ' + average.toFixed(1) + ' cm');
console.log('Highest: ' + highest[1] + ' cm on ' + highest[0]);
if (highest[1] > 35) console.log('Check the leaky dams after the next heavy rain.');
`;

const woodlandSh = `# Willow Brook at a glance. In Terminal, run:  sh /Projects/scripts/woodland.sh
echo "Willow Brook Wood"
echo
echo "Trees on order:"
cat /Documents/species.csv
echo
echo "Pictures of the wood:"
ls /Pictures
`;

export const projectFiles = {
  '/Projects/sapling-planner/index.html': plannerHtml,
  '/Projects/sapling-planner/style.css': plannerCss,
  '/Projects/sapling-planner/planner.js': plannerJs,
  '/Projects/sapling-planner/README.md': '# Sapling planner\n\nA small page for trying out where trees could go in the glade before digging.\nOpen `index.html` in Code and press the preview button, then click in the glade.\n',
  '/Projects/scripts/brook-log.js': brookLog,
  '/Projects/scripts/woodland.sh': woodlandSh,
};

export const invoice = (t) => `CWM NURSERY — native bare-root trees
Order for: Willow Brook Wood
Delivery:  ${t.pretty(t.day(0))}

240 whips, 40-60 cm, local provenance ........ $276.75
Delivery (village rate) ....................... $12.00
                                     Total    $288.75

Paid with thanks. Heel them in if you cannot plant the same day.
Elis
`;
