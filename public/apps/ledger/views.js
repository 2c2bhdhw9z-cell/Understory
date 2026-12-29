// The Overview, Budgets and Accounts pages.
import { html, useState, useEffect, useRef, Button, IconButton, EmptyState, Segmented, cls, fmt } from '@os/ui';
import * as M from './model.js';
import { isTouch } from '/core/device.js';
import { Donut, MonthBars } from './charts.js';

// Transfers between your own accounts are neither income nor spending.
const inMonth = (txs, month) => txs.filter((t) => !t.transfer && M.monthOf(t.date) === month);
const totals = (list) => ({ income: M.sum(list.filter((t) => t.amount > 0)), spent: -M.sum(list.filter((t) => t.amount < 0)) });
const slicesOf = (list, colorOf) => {
  const by = new Map();
  for (const t of list) if (t.amount < 0) by.set(t.category || 'Uncategorised', (by.get(t.category || 'Uncategorised') || 0) + M.cents(-t.amount));
  const sorted = [...by].sort((a, b) => b[1] - a[1]);
  const slices = sorted.slice(0, 8).map(([name, v]) => ({ name, value: v / 100, color: colorOf(name) }));
  if (sorted.length > 8) slices.push({ name: 'Everything else', value: sorted.slice(8).reduce((s, x) => s + x[1], 0) / 100, color: 'var(--muted)' });
  return slices;
};
const spentOn = (list, category) => -M.sum(list.filter((t) => t.amount < 0 && (t.category || 'Uncategorised') === category));
const balanceOf = (account, txs, today) => M.sum([{ amount: account.opening || 0 }, ...txs.filter((t) => t.account === account.name && t.date <= today)]);

function Bar({ spent, limit, cash }) {
  const ratio = limit ? spent / limit : 0;
  const left = (M.cents(limit) - M.cents(spent)) / 100;
  return html`<div class="ledger-budgetbar">
    <div class="ledger-track" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow=${Math.round(ratio * 100)}><span class=${cls(ratio > 1 ? 'over' : ratio > 0.8 && 'near')} style=${`width:${Math.min(100, ratio * 100)}%`}></span></div>
    <div class="row small muted"><span class="grow">${cash(spent)} of ${cash(limit)} (${Math.round(ratio * 100)}%)</span><span class=${cls(left < 0 && 'ledger-overtext')}>${left < 0 ? `${cash(-left)} over` : `${cash(left)} left`}</span></div>
  </div>`;
}

function Year({ txs, year, cash, currency, colorOf, openMonth, step }) {
  const list = txs.filter((t) => !t.transfer && t.date.startsWith(year));
  const all = totals(list);
  const months = Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`).map((month) => ({ month, ...totals(inMonth(list, month)) }));
  const used = months.filter((m) => m.income || m.spent);
  const net = (m) => (M.cents(m.income) - M.cents(m.spent)) / 100;
  const arrows = html`<div class="row ledger-scope"><${IconButton} icon="chevron-left" title="Previous year" onClick=${() => step(-12)} /><strong>${year}</strong><${IconButton} icon="chevron-right" title="Next year" onClick=${() => step(12)} /></div>`;
  if (!list.length) return html`<div>${arrows}<${EmptyState} icon="calendar" title=${`Nothing recorded in ${year}`} /></div>`;
  return html`<div>${arrows}<div class="ledger-panels">
    <section class="card"><h3>${year} at a glance</h3>
      <table class="grid ledger-year"><thead><tr><th>Month</th><th>Income</th><th>Spending</th><th>Net</th></tr></thead><tbody>
        ${used.map((m) => html`<tr key=${m.month}><td><button type="button" class="btn btn-small btn-ghost" onClick=${() => openMonth(m.month)}>${M.monthName(m.month, { month: 'long' })}</button></td><td>${cash(m.income)}</td><td>${cash(m.spent)}</td><td>${cash(net(m), true)}</td></tr>`)}
        <tr class="ledger-total"><td>Whole year</td><td>${cash(all.income)}</td><td>${cash(all.spent)}</td><td>${cash(net(all), true)}</td></tr></tbody></table>
      <p class="muted small">Average spending in months with entries: ${cash(all.spent / used.length)}</p></section>
    <section class="card"><h3>Spending by category in ${year}</h3>
      ${all.spent > 0 ? html`<${Donut} slices=${slicesOf(list, colorOf)} total=${all.spent} currency=${currency} />` : html`<p class="muted">Nothing spent.</p>`}</section>
  </div></div>`;
}

export function Overview({ txs, budgets, rules, accounts, month, today, cash, currency, colorOf, setMonth, showCategory, setTab }) {
  const [scope, setScope] = useState('month');
  if (!txs.length) {
    return html`<${EmptyState} icon="wallet" title="No transactions yet" hint="Record what you earn and spend; charts and budgets fill in from your entries.">
      <div class="row"><${Button} variant="primary" icon="plus" onClick=${() => setTab('tx')}>Add a transaction<//><${Button} icon="repeat" onClick=${() => setTab('recurring')}>Set up a recurring entry<//></div><//>`;
  }
  const list = inMonth(txs, month);
  const income = M.sum(list.filter((t) => t.amount > 0));
  const spent = -M.sum(list.filter((t) => t.amount < 0));
  const before = -M.sum(inMonth(txs, M.addMonths(month, -1)).filter((t) => t.amount < 0));
  const balances = accounts.map((a) => ({ a, value: balanceOf(a, txs, today) }));
  const slices = slicesOf(list, colorOf);
  const months = Array.from({ length: 12 }, (_, i) => M.addMonths(month, i - 11)).map((m) => {
    const of = inMonth(txs, m);
    return { month: m, income: M.sum(of.filter((t) => t.amount > 0)), spent: -M.sum(of.filter((t) => t.amount < 0)) };
  });
  const card = (label, value, extra, tone) => html`<div class=${cls('card ledger-card', tone)}><span class="muted small">${label}</span><strong>${value}</strong>${extra && html`<span class="muted small">${extra}</span>`}</div>`;
  const soon = rules.filter((r) => r.next > today).slice(0, 5);
  const scopes = html`<div class="ledger-scope"><${Segmented} options=${[{ value: 'month', label: 'Month' }, { value: 'year', label: 'Year' }]} value=${scope} onChange=${setScope} /></div>`;
  if (scope === 'year') return html`<div>${scopes}<${Year} txs=${txs} year=${month.slice(0, 4)} cash=${cash} currency=${currency} colorOf=${colorOf} openMonth=${(m) => { setMonth(m); setScope('month'); }} step=${(n) => setMonth(M.addMonths(month, n))} /></div>`;
  return html`<div class="ledger-overview">
    ${scopes}
    <div class="ledger-cards">
      ${card('Income', cash(income), null, 'in')}
      ${card('Spending', cash(spent), before ? `${spent > before ? 'up' : 'down'} ${cash(Math.abs((M.cents(spent) - M.cents(before)) / 100))} on the month before` : null, 'out')}
      ${card('Net this month', cash((M.cents(income) - M.cents(spent)) / 100, true), income ? `${Math.round(((income - spent) / income) * 100)}% of income kept` : null)}
      ${card('Balance today', cash(M.sum(balances, (b) => b.value)), balances.map((b) => `${b.a.name} ${cash(b.value)}`).join(' · '))}
    </div>
    <div class="ledger-panels">
      <section class="card"><h3>Spending by category</h3>
        ${spent > 0 ? html`<${Donut} slices=${slices} total=${spent} currency=${currency} onPick=${(name) => showCategory(name === 'Everything else' ? '' : name)} />` : html`<p class="muted">Nothing spent in ${M.monthName(month)}.</p>`}</section>
      <section class="card"><h3>Budgets</h3>
        ${budgets.map((b) => ({ b, s: spentOn(list, b.category) })).sort((x, y) => y.s / y.b.limit - x.s / x.b.limit).slice(0, 6).map(({ b, s }) => html`<div key=${b.id}><div class="small"><span class="ledger-dot" style=${`background:${colorOf(b.category)}`}></span> ${b.category}</div><${Bar} spent=${s} limit=${b.limit} cash=${cash} /></div>`)}
        ${!budgets.length && html`<p class="muted">No budgets yet.</p>`}
        <${Button} small onClick=${() => setTab('budgets')}>Edit budgets<//></section>
      <section class="card ledger-wide"><h3>Last 12 months</h3><${MonthBars} months=${months} current=${month} currency=${currency} onPick=${setMonth} /></section>
      ${soon.length > 0 && html`<section class="card ledger-wide"><h3>Coming up</h3>
        ${soon.map((r) => html`<div class="row small" key=${r.id}><span class="muted">${fmt.date(new Date(r.next + 'T12:00'))}</span><span class="grow ellipsis">${r.payee || r.category}</span><strong>${cash(r.amount, true)}</strong></div>`)}</section>`}
    </div>
  </div>`;
}

/** A text box that saves when you press Enter or leave it, and follows outside changes while idle. */
function Field({ value, onCommit, label, ...rest }) {
  const [text, setText] = useState(value);
  const active = useRef(false);
  useEffect(() => { if (!active.current) setText(value); }, [value]);
  // onCommit answers false to refuse the text, or a string saying how it was stored.
  const commit = async () => {
    if (text === value) return;
    const stored = await onCommit(text);
    if (stored === false) setText(value);
    else if (typeof stored === 'string') setText(stored);
  };
  return html`<input class="input" aria-label=${label} value=${text} onInput=${(e) => setText(e.target.value)} onFocus=${() => { active.current = true; }}
    onBlur=${() => { active.current = false; commit(); }} onKeyDown=${(e) => { if (e.key === 'Enter') { e.preventDefault(); commit(); } }} ...${rest} />`;
}

export function Budgets({ ctx, txs, budgets, categories, month, cash, budgetCol }) {
  const chain = useRef(Promise.resolve());
  const list = inMonth(txs, month);
  const expense = categories.filter((c) => c.kind === 'expense');
  const total = M.sum(budgets, (b) => b.limit);
  const spent = M.sum(budgets.map((b) => ({ amount: spentOn(list, b.category) })));
  const set = (category, text) => {
    const limit = Math.abs(M.parseAmount(text));
    if (text.trim() && !Number.isFinite(limit)) { ctx.toast('Enter a monthly limit such as 250.'); return false; }
    chain.current = chain.current.then(async () => {
      const old = (await budgetCol.list()).find((b) => b.category === category);
      if (!text.trim() || !limit) {
        if (old) { await budgetCol.remove(old.id); ctx.toast(`Removed the ${category} budget`, { action: 'Undo', onAction: () => budgetCol.create(old) }); }
      } else if (old) await budgetCol.update(old.id, { limit });
      else await budgetCol.create({ category, limit });
    }).catch((e) => ctx.toast(e.message));
    return text.trim() && limit ? String(limit) : '';
  };
  return html`<div>
    <h3>Monthly budgets: ${M.monthName(month)}</h3>
    ${budgets.length > 0 ? html`<div class="card"><strong>All budgets together</strong><${Bar} spent=${spent} limit=${total} cash=${cash} /></div>`
      : html`<p class="muted">Type a monthly limit beside a category${isTouch() ? '; it saves when you tap elsewhere' : ' and press Enter'}. It applies to every month.</p>`}
    <div class="ledger-budgets">${expense.map((c) => {
      const budget = budgets.find((b) => b.category === c.name);
      const s = spentOn(list, c.name);
      return html`<div class="ledger-budget" key=${c.id}>
        <span class="ledger-dot" style=${`background:${c.color}`}></span><span class="ledger-budgetname ellipsis">${c.name}</span>
        <div class="grow">${budget ? html`<${Bar} spent=${s} limit=${budget.limit} cash=${cash} />` : html`<span class="muted small">${cash(s)} spent, no budget</span>`}</div>
        <${Field} label=${`Budget for ${c.name}`} placeholder="No limit" inputmode="decimal" value=${budget ? String(budget.limit) : ''} onCommit=${(t) => set(c.name, t)} />
      </div>`;
    })}</div>
  </div>`;
}

function MoveDialog({ what, name, used, others, cancels, close }) {
  const [to, setTo] = useState(others[0]);
  const gone = cancels ? cancels(to).length / 2 : 0;
  return html`<h3>Delete “${name}”</h3>
    <p>${used} ${used === 1 ? 'entry uses' : 'entries use'} this ${what}. Move ${used === 1 ? 'it' : 'them'} to:</p>
    <select class="input" aria-label="Move to" value=${to} onChange=${(e) => setTo(e.target.value)}>${others.map((n) => html`<option key=${n} value=${n}>${n}</option>`)}</select>
    ${gone > 0 && html`<p class="small muted">${gone === 1 ? '1 transfer' : `${gone} transfers`} between “${name}” and “${to}” will be removed: money cannot move from an account to itself.</p>`}
    <div class="actions"><${Button} onClick=${() => close(null)}>Cancel<//><${Button} variant="danger" onClick=${() => close(to)}>Move and delete<//></div>`;
}

export function Accounts({ ctx, txs, budgets, rules, accounts, categories, today, cash, currency, setCurrency, cols }) {
  const [account, setAccount] = useState({ name: '', opening: '' });
  const [category, setCategory] = useState({ name: '', kind: 'expense' });
  const taken = (list, name, id) => list.some((x) => x.id !== id && x.name.toLowerCase() === name.toLowerCase());
  const relabel = async (field, from, to) => {
    for (const t of txs.filter((x) => x[field] === from)) await cols.txCol.update(t.id, { [field]: to });
    for (const r of rules.filter((x) => x[field] === from)) await cols.ruleCol.update(r.id, { [field]: to });
    // Transfers name the other account in their title.
    if (field === 'account') for (const t of txs.filter((x) => x.transfer)) {
      const side = ['Transfer to ', 'Transfer from '].find((p) => t.payee === p + from);
      if (side) await cols.txCol.update(t.id, { payee: side + to });
    }
  };
  const rename = async (field, list, col, doc, text) => {
    const name = text.trim();
    if (!name || taken(list, name, doc.id)) { ctx.toast(name ? `“${name}” already exists.` : 'A name is needed.'); return false; }
    await col.update(doc.id, { name });
    await relabel(field, doc.name, name);
    if (field === 'category') for (const b of budgets.filter((x) => x.category === doc.name)) await cols.budgetCol.update(b.id, { category: name });
  };
  // Both entries of every transfer between two accounts: once the two are one, they cancel out.
  const transfersBetween = (a, b) => {
    const legs = txs.filter((t) => typeof t.transfer === 'string' && (t.account === a || t.account === b));
    return legs.filter((t) => legs.some((o) => o.transfer === t.transfer && o.account !== t.account && o.amount === -t.amount));
  };
  const remove = async (field, col, doc, others) => {
    const mine = txs.filter((t) => t[field] === doc.name);
    const myRules = rules.filter((r) => r[field] === doc.name);
    const myBudgets = field === 'category' ? budgets.filter((b) => b.category === doc.name) : [];
    const titled = field === 'account' ? txs.filter((t) => t.transfer && [`Transfer to ${doc.name}`, `Transfer from ${doc.name}`].includes(t.payee)) : [];
    let to = null;
    let cancelled = [];
    if (mine.length + myRules.length) {
      const cancels = field === 'account' && ((dest) => transfersBetween(doc.name, dest));
      to = await ctx.modal(({ close }) => html`<${MoveDialog} what=${field} name=${doc.name} used=${mine.length + myRules.length} others=${others} cancels=${cancels} close=${close} />`);
      if (!to) return;
      if (cancels) cancelled = cancels(to);
      await relabel(field, doc.name, to);
      for (const t of cancelled) await cols.txCol.remove(t.id);
    }
    for (const b of myBudgets) await cols.budgetCol.remove(b.id);
    await col.remove(doc.id);
    ctx.toast(`Deleted the ${field} “${doc.name}”`, { action: 'Undo', onAction: async () => {
      await col.create(doc);
      for (const t of cancelled) await cols.txCol.create(t).catch(() => {});
      for (const t of mine) await cols.txCol.update(t.id, { [field]: doc.name }).catch(() => {});
      for (const t of titled) await cols.txCol.update(t.id, { payee: t.payee }).catch(() => {});
      for (const r of myRules) await cols.ruleCol.update(r.id, { [field]: doc.name }).catch(() => {});
      for (const b of myBudgets) await cols.budgetCol.create(b).catch(() => {});
    } });
  };
  const addAccount = async (e) => {
    e.preventDefault();
    const name = account.name.trim();
    const opening = account.opening.trim() ? M.parseAmount(account.opening) : 0;
    if (!name) return ctx.toast('Name the account first.');
    if (taken(accounts, name)) return ctx.toast(`“${name}” already exists.`);
    if (!Number.isFinite(opening)) return ctx.toast('The opening balance is not a number.');
    setAccount({ name: '', opening: '' });
    await cols.accountCol.create({ name, opening });
  };
  const addCategory = async (e) => {
    e.preventDefault();
    const name = category.name.trim();
    if (!name) return ctx.toast('Name the category first.');
    if (taken(categories, name)) return ctx.toast(`“${name}” already exists.`);
    setCategory({ ...category, name: '' });
    await cols.categoryCol.create({ name, kind: category.kind, color: M.COLORS[categories.length % M.COLORS.length] });
  };
  return html`<div class="ledger-manage">
    <section class="card"><h3>Accounts</h3>
      <div class="ledger-managehead muted small"><span class="grow">Name</span><span class="ledger-opening">Opening balance</span><span class="ledger-bal">Balance today</span><span class="ledger-gap"></span></div>
      ${accounts.map((a) => html`<div class="ledger-managerow" key=${a.id}>
        <${Field} label=${`Name of account ${a.name}`} value=${a.name} onCommit=${(t) => rename('account', accounts, cols.accountCol, a, t)} />
        <${Field} label=${`Opening balance of ${a.name}`} class="input ledger-opening" inputmode="decimal" value=${String(a.opening || 0)} onCommit=${(t) => { const n = t.trim() ? M.parseAmount(t) : 0; if (!Number.isFinite(n)) return false; return cols.accountCol.update(a.id, { opening: n }); }} />
        <strong class="ledger-bal">${cash(balanceOf(a, txs, today))}</strong>
        <${IconButton} icon="trash-2" title=${`Delete account ${a.name}`} disabled=${accounts.length < 2} onClick=${() => remove('account', cols.accountCol, a, accounts.filter((x) => x.id !== a.id).map((x) => x.name))} />
      </div>`)}
      <form class="ledger-managerow" onSubmit=${addAccount}>
        <input class="input" aria-label="New account name" placeholder="New account, e.g. Savings" value=${account.name} onInput=${(e) => setAccount({ ...account, name: e.target.value })} />
        <input class="input ledger-opening" aria-label="New account opening balance" inputmode="decimal" placeholder="0.00" value=${account.opening} onInput=${(e) => setAccount({ ...account, opening: e.target.value })} />
        <button type="submit" class="btn">Add account</button>
      </form>
    </section>
    <section class="card"><h3>Categories</h3>
      ${['expense', 'income'].map((kind) => html`<div key=${kind}><div class="side-title">${kind === 'expense' ? 'Spending' : 'Income'}</div>
        ${categories.filter((c) => c.kind === kind).map((c) => html`<div class="ledger-managerow" key=${c.id}>
          <button type="button" class="ledger-colour" style=${`background:${c.color}`} title=${`Colour of ${c.name}`} aria-label=${`Colour of ${c.name}`}
            onClick=${(e) => ctx.contextMenu(e, M.COLORS.map((color, i) => ({ label: `Colour ${i + 1}`, color, checked: color === c.color, onClick: () => cols.categoryCol.update(c.id, { color }) })))}></button>
          <${Field} label=${`Name of category ${c.name}`} value=${c.name} onCommit=${(t) => rename('category', categories, cols.categoryCol, c, t)} />
          <${IconButton} icon="trash-2" title=${`Delete category ${c.name}`} disabled=${categories.filter((x) => x.kind === kind).length < 2}
            onClick=${() => remove('category', cols.categoryCol, c, categories.filter((x) => x.kind === kind && x.id !== c.id).map((x) => x.name))} />
        </div>`)}</div>`)}
      <form class="ledger-managerow" onSubmit=${addCategory}>
        <input class="input" aria-label="New category name" placeholder="New category" value=${category.name} onInput=${(e) => setCategory({ ...category, name: e.target.value })} />
        <select class="input" aria-label="New category type" value=${category.kind} onChange=${(e) => setCategory({ ...category, kind: e.target.value })}><option value="expense">Spending</option><option value="income">Income</option></select>
        <button type="submit" class="btn">Add category</button>
      </form>
    </section>
    <label class="row">Currency symbol <select class="input" aria-label="Currency symbol" value=${currency} onChange=${(e) => setCurrency(e.target.value)}>
      ${['$', '€', '£', '¥', '₹', 'CHF', 'kr', 'zł', 'R$', ''].map((c) => html`<option key=${c} value=${c}>${c || 'None'}</option>`)}</select></label>
  </div>`;
}
