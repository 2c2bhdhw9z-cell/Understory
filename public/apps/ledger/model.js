// Money, months, recurring dates and CSV for Ledger. Dates are local 'YYYY-MM-DD'; sums are done in cents.
export const COLORS = ['#5f9e4a', '#3b8fb8', '#c98a1c', '#bd4f77', '#8a67c2', '#c4683d', '#2a9884', '#a2912a', '#6b7fd0', '#b05555', '#7d8b7f'];

const pad = (n) => String(n).padStart(2, '0');
export const iso = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const monthOf = (date) => String(date).slice(0, 7);
export const addMonths = (month, n) => { const [y, m] = month.split('-').map(Number); const d = new Date(y, m - 1 + n, 1); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; };
export const monthName = (month, opts = { month: 'long', year: 'numeric' }) => { const [y, m] = month.split('-').map(Number); return new Date(y, m - 1, 1).toLocaleDateString([], opts); };
export const daysIn = (month) => { const [y, m] = month.split('-').map(Number); return new Date(y, m, 0).getDate(); };
export const validDate = (s) => /^\d{4}-\d\d-\d\d$/.test(s) && Number(s.slice(5, 7)) >= 1 && Number(s.slice(5, 7)) <= 12 && Number(s.slice(8)) >= 1 && Number(s.slice(8)) <= daysIn(monthOf(s));
/** `date`'s day of the month, inside another month. */
export const sameDayIn = (month, day) => `${month}-${pad(Math.min(day, daysIn(month)))}`;

/** The next occurrence; monthly and yearly entries stay on their day (the 31st becomes the last day). */
export function advance(date, every, day = Number(date.slice(8))) {
  if (every === 'weekly') { const d = new Date(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8)) + 7); return iso(d); }
  return sameDayIn(addMonths(monthOf(date), every === 'yearly' ? 12 : 1), day);
}

export const cents = (n) => Math.round((Number(n) || 0) * 100);
export const sum = (list, pick = (t) => t.amount) => list.reduce((s, t) => s + cents(pick(t)), 0) / 100;
export function money(n, currency = '$', sign = false) {
  const text = Math.abs(n).toLocaleString([], { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const unit = currency.length > 1 ? currency + ' ' : currency;
  return `${n < -0.004 ? '−' : sign && n > 0.004 ? '+' : ''}${unit}${text}`;
}

/** "1,234.50", "1.234,50", "12,5", "(3.20)", "$ -4" → a number; NaN when it is not one. */
export function parseAmount(input) {
  let s = String(input ?? '').trim().replace(/[\s\u00a0'’]/g, '').replace(/−/g, '-');
  const negative = /^\(.*\)$/.test(s) || s.includes('-');
  s = s.replace(/[()+\-]/g, '').replace(/^(?:[$€£¥₹]|[A-Za-z]{2,3}\.?)|(?:[$€£¥₹]|[A-Za-z]{2,3}\.?)$/g, '');
  const dot = s.lastIndexOf('.');
  const comma = s.lastIndexOf(',');
  if (dot >= 0 && comma >= 0) s = dot > comma ? s.replace(/,/g, '') : s.replace(/\./g, '').replace(',', '.');
  else if (comma >= 0) s = /^\d{1,3}(,\d{3})+$/.test(s) ? s.replace(/,/g, '') : s.replace(',', '.');
  else if (/^\d{1,3}(\.\d{3}){2,}$/.test(s)) s = s.replace(/\./g, '');
  if (!/^(\d+\.?\d*|\.\d+)$/.test(s)) return NaN;
  const n = Math.round(Number(s) * 100) / 100;
  return n < 1e12 ? (negative ? -n : n) : NaN;
}

// ---------------------------------------------------------------- CSV

export function parseCSV(text) {
  const body = String(text).replace(/^\uFEFF/, '');
  const head = body.split(/\r?\n/)[0];
  const delimiter = [',', ';', '\t'].map((d) => [d, head.split(d).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (quoted) {
      if (c === '"' && body[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') quoted = false; else cell += c;
    } else if (c === '"' && !cell) quoted = true;
    else if (c === delimiter) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && body[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((x) => x.trim()));
}

const COLUMNS = ['date', 'amount', 'category', 'payee', 'note', 'account'];
// A leading quote keeps spreadsheets from running text such as "=1+1" as a formula.
const csvCell = (v, text) => {
  let s = String(v ?? '');
  if (text && /^[=+\-@\t]/.test(s)) s = "'" + s;
  return /[",;\n\r]/.test(s) || s !== s.trim() ? `"${s.replace(/"/g, '""')}"` : s;
};
export const toCSV = (list) => [COLUMNS.join(','), ...list.map((t) => COLUMNS.map((k) => (k === 'amount' ? Number(t.amount).toFixed(2) : csvCell(t[k], k !== 'date'))).join(','))].join('\r\n') + '\r\n';

const ALIASES = {
  date: ['date', 'transaction date', 'booking date', 'posted date'], amount: ['amount', 'value', 'sum'], debit: ['debit', 'withdrawal', 'paid out', 'money out'],
  credit: ['credit', 'deposit', 'paid in', 'money in'], category: ['category'], payee: ['payee', 'description', 'merchant', 'name'], note: ['note', 'notes', 'memo', 'reference'], account: ['account'],
};

function readDate(value, monthFirst) {
  const s = String(value).trim();
  let m = /^(\d{4})[-/.](\d\d?)[-/.](\d\d?)/.exec(s);
  let out = m && `${m[1]}-${pad(m[2])}-${pad(m[3])}`;
  if (!m && (m = /^(\d\d?)[-/.](\d\d?)[-/.](\d{4}|\d\d)$/.exec(s))) {
    const [a, b] = [Number(m[1]), Number(m[2])];
    const [month, day] = a > 12 ? [b, a] : b > 12 || monthFirst ? [a, b] : [b, a];
    out = `${m[3].length === 2 ? '20' + m[3] : m[3]}-${pad(month)}-${pad(day)}`;
  }
  return out && validDate(out) ? out : '';
}

/** CSV text → {entries, skipped}. Throws when there is no date or amount column. */
export function readTransactions(text, { monthFirst = new Intl.DateTimeFormat().formatToParts(new Date())[0].type === 'month' } = {}) {
  const [header, ...rows] = parseCSV(text);
  const names = (header || []).map((h) => h.trim().toLowerCase());
  const at = Object.fromEntries(Object.entries(ALIASES).map(([key, list]) => [key, names.findIndex((n) => list.includes(n))]));
  if (at.date < 0 || (at.amount < 0 && at.debit < 0 && at.credit < 0)) throw new Error('The first line needs column names including “date” and “amount”.');
  // If any row can only be day-first (25/12) or month-first (12/25), the whole file is read that way.
  for (const r of rows) {
    const m = /^(\d\d?)[-/.](\d\d?)[-/.]/.exec((r[at.date] || '').trim());
    if (m && Number(m[1]) > 12) { monthFirst = false; break; }
    if (m && Number(m[2]) > 12) { monthFirst = true; break; }
  }
  const cell = (r, key) => (at[key] >= 0 ? (r[at[key]] || '').trim().replace(/^'(?=[=+\-@])/, '') : '');
  const entries = [];
  let skipped = 0;
  for (const r of rows) {
    const date = readDate(cell(r, 'date'), monthFirst);
    let amount = parseAmount(cell(r, 'amount'));
    if (at.amount < 0) {
      const out = parseAmount(cell(r, 'debit'));
      amount = out ? -Math.abs(out) : Math.abs(parseAmount(cell(r, 'credit')));
    }
    if (!date || !Number.isFinite(amount) || !amount) { skipped++; continue; }
    entries.push({ date, amount, category: cell(r, 'category'), payee: cell(r, 'payee'), note: cell(r, 'note'), account: cell(r, 'account') });
  }
  return { entries, skipped };
}
export const sameEntry = (a, b) => a.date === b.date && cents(a.amount) === cents(b.amount) && ['payee', 'category', 'account', 'note'].every((k) => (a[k] || '') === (b[k] || ''));
