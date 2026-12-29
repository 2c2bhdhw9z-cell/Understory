// New workbooks: blank, a monthly budget and a gradebook. Sample figures are there to be typed over.
import { cellName, colName } from './formula.js';
import { newBook, newSheet } from './model.js';

/** rows of values (strings) → cells; style(r, c) may add formatting. */
function fill(sheet, rows, style = () => null) {
  rows.forEach((row, r) => row.forEach((v, c) => {
    const s = style(r, c);
    if (v !== '' || s) sheet.cells[cellName(r, c)] = s ? { v: String(v), s } : { v: String(v) };
  }));
  return sheet;
}
const HEAD = { b: true, bg: '#cfe6c4' };
const TOTAL = { b: true, bg: '#eef2e6' };

function budget() {
  const sheet = newSheet('Budget');
  const items = [['Rent', 1200, 1200], ['Groceries', 400, 436], ['Transport', 150, 118], ['Utilities', 180, 192], ['Eating out', 120, 164], ['Savings', 300, 300]];
  const first = 5;
  const last = first + items.length - 1;
  const rows = [
    ['Monthly budget (sample figures, type over them)'],
    ['Income', 2800],
    [''],
    ['Category', 'Planned', 'Actual', 'Left over'],
    ...items.map(([name, plan, real], i) => [name, plan, real, `=B${first + i}-C${first + i}`]),
    ['Total', `=SUM(B${first}:B${last})`, `=SUM(C${first}:C${last})`, `=SUM(D${first}:D${last})`],
    [''],
    ['Income after spending', `=B2-C${last + 1}`],
    ['Status', `=IF(C${last + 1}<=B${last + 1},"Within plan","Over plan by "&(C${last + 1}-B${last + 1}))`],
  ];
  fill(sheet, rows, (r, c) => {
    if (r === 0) return c === 0 ? { b: true } : null;
    if (r === 3) return { ...HEAD, al: c ? 'right' : undefined };
    const money = c > 0 && ((r >= 4 && r <= last) || r === 1 || r === last + 2);
    if (r === last) return money ? { ...TOTAL, fmt: 'currency' } : TOTAL;
    return money ? { fmt: 'currency' } : null;
  });
  sheet.cols = { 0: 170, 1: 110, 2: 110, 3: 110 };
  sheet.charts = [{ id: 'budget1', type: 'bar', title: 'Planned and actual', range: { r1: 3, c1: 0, r2: last - 1, c2: 2 }, x: 612, y: 26, w: 420, h: 290 }];
  return { name: 'Budget', book: newBook([sheet]) };
}

function gradebook() {
  const sheet = newSheet('Grades');
  const students = [['Student A', 88, 92, 79, 85], ['Student B', 72, 68, 75, 81], ['Student C', 95, 91, 97, 93], ['Student D', 64, 70, 58, 66], ['Student E', 83, 77, 86, 90]];
  const first = 2;
  const last = first + students.length - 1;
  const rows = [
    ['Student', 'Quiz 1', 'Quiz 2', 'Midterm', 'Final', 'Average', 'Grade'],
    ...students.map((s, i) => {
      const n = first + i;
      return [...s, `=ROUND(AVERAGE(B${n}:E${n}),1)`, `=IF(F${n}>=90,"A",IF(F${n}>=80,"B",IF(F${n}>=70,"C",IF(F${n}>=60,"D","F"))))`];
    }),
    ...[['Class average', 'AVERAGE'], ['Highest', 'MAX'], ['Lowest', 'MIN'], ['Median', 'MEDIAN']].map(([label, fn]) =>
      [label, ...[1, 2, 3, 4, 5].map((c) => (fn === 'AVERAGE' ? `=ROUND(AVERAGE(${colName(c)}${first}:${colName(c)}${last}),1)` : `=${fn}(${colName(c)}${first}:${colName(c)}${last})`))]),
    [''],
    ['Students with an A', `=COUNTIF(G${first}:G${last},"A")`],
  ];
  fill(sheet, rows, (r, c) => {
    if (r === 0) return { ...HEAD, al: c ? 'right' : undefined };
    if (r > students.length && r <= students.length + 4) return TOTAL;
    return c === 6 && r <= students.length ? { al: 'right' } : null;
  });
  sheet.cols = { 0: 150 };
  sheet.charts = [{ id: 'grades1', type: 'bar', title: 'Scores by student', range: { r1: 0, c1: 0, r2: last - 1, c2: 4 }, x: 20, y: 344, w: 560, h: 260 }];
  return { name: 'Gradebook', book: newBook([sheet]) };
}

export function template(kind) {
  if (kind === 'budget') return budget();
  if (kind === 'gradebook') return gradebook();
  return { name: 'Untitled', book: newBook() };
}
