// Ledger: transactions, accounts, categories, monthly budgets, recurring entries, charts and CSV.
import {
  html, render, useState, useEffect, useRef, useCollection, usePref, Button, IconButton, Icon, EmptyState, SearchBox, Segmented, cls, fmt, downloadBlob,
} from '@os/ui';
import * as M from './model.js';
import { TxForm, emptyDraft, draftOf, readDraft } from './forms.js';
import { Overview, Budgets, Accounts } from './views.js';
import { Roots, docRef } from '/core/roots.js';
import { isPhone, isTouch } from '/core/device.js';

const TABS = [['overview', 'Overview'], ['tx', 'Transactions'], ['budgets', 'Budgets'], ['recurring', 'Recurring'], ['accounts', 'Accounts']].map(([value, label]) => ({ value, label }));
const CATEGORIES = [['Groceries', 'expense'], ['Eating out', 'expense'], ['Rent', 'expense'], ['Utilities', 'expense'], ['Transport', 'expense'], ['Health', 'expense'], ['Shopping', 'expense'], ['Fun', 'expense'], ['Other', 'expense'], ['Salary', 'income'], ['Other income', 'income']];
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-');

/** What a fresh ledger starts with; fixed ids mean it can never be created twice. */
async function seed(accounts, categories) {
  if (!(await accounts.list()).length) for (const name of ['Bank', 'Cash']) await accounts.create({ id: 'acc-' + slug(name), name, opening: 0 }).catch(() => {});
  if (!(await categories.list()).length) for (const [i, [name, kind]] of CATEGORIES.entries()) await categories.create({ id: 'cat-' + slug(name), name, kind, color: M.COLORS[i % M.COLORS.length] }).catch(() => {});
}

function Ledger({ ctx }) {
  const [txDocs, txCol] = useCollection(ctx, 'transactions');
  const [budgetDocs, budgetCol] = useCollection(ctx, 'budgets');
  const [ruleDocs, ruleCol] = useCollection(ctx, 'ledger_rules');
  const [accountDocs, accountCol] = useCollection(ctx, 'ledger_accounts');
  const [categoryDocs, categoryCol] = useCollection(ctx, 'ledger_categories');
  const [today, setToday] = useState(M.iso());
  const [month, setMonthRaw] = useState(M.monthOf(M.iso()));
  const [tab, setTab] = usePref(ctx, 'tab', 'overview');
  const [currency, setCurrency] = usePref(ctx, 'currency', '$');
  const [add, setAdd] = useState(() => emptyDraft(M.iso()));
  const [ruleAdd, setRuleAdd] = useState(null);
  const [edit, setEdit] = useState(null); // {id, rule, draft}
  const [filter, setFilter] = useState({ q: '', category: '', account: '', all: false });
  const [problem, setProblem] = useState('');
  const [again, setAgain] = useState(0);
  const amountRef = useRef();
  const filePick = useRef();
  const editBox = useRef();
  const busy = useRef(false);
  const generating = useRef(false);
  const wanted = useRef(ctx.args?.id ? ctx.args : null);

  const ready = txDocs && budgetDocs && ruleDocs && accountDocs && categoryDocs;
  const txs = txDocs || [];
  const budgets = budgetDocs || [];
  const rules = [...(ruleDocs || [])].sort((a, b) => a.next.localeCompare(b.next));
  const accounts = accountDocs || [];
  const categories = categoryDocs || [];
  const cash = (n, sign) => M.money(n, currency, sign);

  const setMonth = (m) => {
    setMonthRaw(m);
    setEdit(null);
    setAdd((d) => (d.amount || d.payee ? d : { ...d, date: m === M.monthOf(today) ? today : M.sameDayIn(m, Number(today.slice(8))) }));
  };

  useEffect(() => { const t = setInterval(() => setToday(M.iso()), 15000); return () => clearInterval(t); }, []);
  useEffect(() => { if (accountDocs && categoryDocs) seed(accountCol, categoryCol); }, [!!accountDocs, !!categoryDocs]);

  // Recurring entries that have fallen due are entered, once each, however long Ledger was closed.
  useEffect(() => {
    if (!ruleDocs || generating.current) return;
    const due = ruleDocs.filter((r) => r.next <= today);
    if (!due.length) return;
    generating.current = true;
    (async () => {
      for (const r of due) {
        let next = r.next;
        for (let i = 0; i < 500 && next <= today; i++) {
          await txCol.create({ id: `rec-${r.id}-${next}`, date: next, amount: r.amount, category: r.category, payee: r.payee, note: r.note, account: r.account, recurring: r.id })
            .catch((e) => { if (e.status !== 409) throw e; });
          next = M.advance(next, r.every, r.day);
        }
        await ruleCol.update(r.id, { next });
      }
    })().then(() => { generating.current = false; setAgain((n) => n + 1); }, (e) => { generating.current = false; ctx.toast(e.message); });
  }, [ruleDocs, today, again]);

  const openItem = (a) => {
    const t = txs.find((x) => x.id === a.id);
    if (t) { setTab('tx'); setMonthRaw(M.monthOf(t.date)); setFilter({ q: '', category: '', account: '', all: false }); startEdit(t); }
    else if (budgets.some((b) => b.id === a.id)) setTab('budgets');
    else if (rules.some((r) => r.id === a.id)) { setTab('recurring'); startEdit(rules.find((r) => r.id === a.id), true); }
  };
  useEffect(() => { if (ready && wanted.current) { openItem(wanted.current); wanted.current = null; } });
  useEffect(() => ctx.onArgs((a) => { if (a?.id) { wanted.current = a; setAgain((n) => n + 1); } }), []);

  // ---------------------------------------------------------------- transactions

  const once = async (job) => {
    if (busy.current) return;
    busy.current = true;
    try { await job(); } catch (e) { ctx.toast(e.message); }
    busy.current = false;
  };
  const ruleFrom = (value, every, next) => ({ amount: value.amount, category: value.category, payee: value.payee, note: value.note, account: value.account, every, day: Number(value.date.slice(8)), next });

  // A transfer is two linked entries; neither counts as income or spending.
  const legs = ({ date, amount, from, to, note }, id) => [
    { date, amount: -amount, account: from, payee: `Transfer to ${to}`, category: 'Transfer', note, transfer: id },
    { date, amount, account: to, payee: `Transfer from ${from}`, category: 'Transfer', note, transfer: id },
  ];
  const pairOf = (t) => (typeof t.transfer === 'string' ? txs.filter((x) => x.transfer === t.transfer) : [t]);
  const submitAdd = () => once(async () => {
    const { value, every, transfer, error } = readDraft(add, categories, accounts);
    if (error) return setProblem(error);
    setProblem('');
    if (transfer) {
      for (const leg of legs(transfer, `x${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`)) await txCol.create(leg);
      setAdd({ ...emptyDraft(add.date), kind: 'transfer', account: add.account, to: add.to });
      setMonthRaw(M.monthOf(transfer.date));
      return ctx.toast(`Moved ${cash(transfer.amount)} from ${transfer.from} to ${transfer.to}`);
    }
    if (every) await ruleCol.create(ruleFrom(value, every, value.date)); // the effect above enters it if it is due
    else await txCol.create(value);
    setAdd({ ...emptyDraft(add.date), kind: add.kind, account: add.account });
    if (value.date <= today || !every) setMonthRaw(M.monthOf(value.date));
    ctx.toast(every && value.date > today ? `Recurring entry saved. First one on ${fmt.date(new Date(value.date + 'T12:00'))}.` : `Added ${cash(value.amount, true)} ${value.payee || value.category}`);
    // On a touch screen the keyboard would stay up over the new entry.
    if (isTouch()) document.activeElement?.blur();
    else amountRef.current?.focus();
  });
  const saveEdit = () => once(async () => {
    const { value, every, transfer, error } = readDraft(edit.draft, categories, accounts);
    if (error) return setProblem(error);
    setProblem('');
    if (transfer) {
      const pair = pairOf(txs.find((t) => t.id === edit.id));
      for (const t of pair) await txCol.update(t.id, legs(transfer, t.transfer)[t.amount < 0 ? 0 : 1]);
      setMonthRaw(M.monthOf(transfer.date));
      return setEdit(null);
    }
    const old = rules.find((r) => r.id === edit.id);
    // Keeping the date keeps the day of the month it is anchored to (the 31st stays the 31st).
    if (edit.rule) await ruleCol.update(edit.id, { ...ruleFrom(value, every, value.date), ...(old?.next === value.date ? { day: old.day } : {}) });
    else {
      const rule = every && await ruleCol.create(ruleFrom(value, every, M.advance(value.date, every)));
      await txCol.update(edit.id, rule ? { ...value, recurring: rule.id } : value);
      setMonthRaw(M.monthOf(value.date));
    }
    setEdit(null);
  });
  const remove = async (id, col = txCol) => {
    const target = col === txCol && txs.find((t) => t.id === id);
    const docs = [];
    for (const t of target ? pairOf(target) : [{ id }]) docs.push(await col.remove(t.id));
    const doc = docs.find((d) => d.id === id) || docs[0];
    setEdit((e) => (e && docs.some((d) => d.id === e.id) ? null : e));
    ctx.toast(doc.transfer && docs.length > 1 ? `Deleted a transfer of ${cash(Math.abs(doc.amount))}` : `Deleted ${col === ruleCol ? 'recurring ' : ''}${doc.payee || doc.category} (${cash(doc.amount, true)})`,
      { action: 'Undo', onAction: async () => { for (const d of docs) await col.create(d).catch((e) => ctx.toast(e.message)); } });
  };
  const startEdit = (t, rule) => {
    setProblem('');
    const draft = draftOf(t, rule ? t.next : t.date);
    const pair = !rule && typeof t.transfer === 'string' ? pairOf(t) : [];
    if (pair.length === 2) Object.assign(draft, { kind: 'transfer', account: pair.find((x) => x.amount < 0)?.account, to: pair.find((x) => x.amount > 0)?.account });
    setEdit({ id: t.id, rule, draft });
  };

  // Editing starts in the amount box; Escape or Cancel hands the keyboard back to the row.
  useEffect(() => {
    if (isTouch()) editBox.current?.scrollIntoView({ block: 'nearest' }); // no keyboard unasked
    else editBox.current?.querySelector('input')?.select();
  }, [edit?.id]);
  const closeEdit = () => {
    const list = editBox.current?.parentNode, id = edit.id;
    setEdit(null);
    setProblem('');
    setTimeout(() => list?.querySelector(`[data-id="${id}"] button`)?.focus(), 30);
  };

  // ---------------------------------------------------------------- what is shown

  const q = filter.q.trim().toLowerCase();
  const shown = txs.filter((t) => (filter.all || M.monthOf(t.date) === month)
    && (!filter.category || (t.category || 'Uncategorised') === filter.category) && (!filter.account || t.account === filter.account)
    && (!q || [t.payee, t.note, t.category, t.account, Math.abs(t.amount).toFixed(2), t.date].join('\n').toLowerCase().includes(q)))
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt);
  const payees = [...new Set(txs.filter((t) => !t.transfer).map((t) => t.payee).filter(Boolean))].sort().slice(0, 200);
  const history = [...txs].sort((a, b) => b.date.localeCompare(a.date));

  // ---------------------------------------------------------------- CSV

  const importText = async (text, from) => {
    let read;
    try { read = M.readTransactions(text); } catch (e) { return ctx.alert(e.message, { title: 'Could not import' }); }
    const entries = read.entries.map((e) => ({ ...e, category: e.category || (e.amount > 0 ? 'Other income' : 'Other'), account: e.account || accounts[0]?.name || 'Bank', ...(e.category === 'Transfer' ? { transfer: true } : {}) }));
    const have = await txCol.list();
    const fresh = entries.filter((e) => !have.some((t) => M.sameEntry(t, e)));
    const known = entries.length - fresh.length;
    if (!fresh.length) return ctx.toast(entries.length ? `All ${entries.length} rows of ${from} are already here.` : `${from} has no rows with a date and an amount.`);
    const ok = await ctx.confirm(`Add ${fresh.length} ${fresh.length === 1 ? 'transaction' : 'transactions'} from ${from}?${known ? ` ${known} already here will be left out.` : ''}${read.skipped ? ` ${read.skipped} ${read.skipped === 1 ? 'row has' : 'rows have'} no readable date or amount.` : ''}`, { title: 'Import CSV', ok: 'Import' });
    if (!ok) return;
    const added = []; // categories and accounts this import creates, so that Undo takes them away again
    for (const name of new Set(fresh.map((e) => e.category))) {
      if (name !== 'Transfer' && !categories.some((c) => c.name === name)) added.push([categoryCol, await categoryCol.create({ name, kind: fresh.find((e) => e.category === name).amount > 0 ? 'income' : 'expense', color: M.COLORS[(categories.length + name.length) % M.COLORS.length] })]);
    }
    for (const name of new Set(fresh.map((e) => e.account))) if (!accounts.some((a) => a.name === name)) added.push([accountCol, await accountCol.create({ name, opening: 0 })]);
    const made = [];
    for (const e of fresh) made.push(await txCol.create(e));
    setTab('tx');
    setFilter({ q: '', category: '', account: '', all: false });
    setMonth(M.monthOf(fresh.map((e) => e.date).sort().pop()));
    ctx.toast(`Imported ${made.length} from ${from}`, { action: 'Undo', onAction: async () => { for (const [col, doc] of [...made.map((t) => [txCol, t]), ...added]) await col.remove(doc.id).catch(() => {}); } });
  };
  const importMenu = (e) => ctx.contextMenu(e, [
    { label: isPhone() ? 'CSV from this phone…' : 'CSV from this computer…', icon: 'upload', onClick: () => filePick.current.click() },
    { label: 'CSV from Files…', icon: 'folder-open', onClick: async () => {
      const path = await ctx.pickFile({ extensions: ['.csv'] });
      if (path) importText(await ctx.fs.readText(path), ctx.paths.basename(path));
    } },
  ]);
  const exportMenu = (e) => {
    if (!txs.length) return ctx.toast('There are no transactions to export yet.');
    const all = () => M.toCSV([...txs].sort((a, b) => a.date.localeCompare(b.date)));
    ctx.contextMenu(e, [
      { label: `Download all (${txs.length}) as .csv`, icon: 'download', onClick: () => downloadBlob('ledger.csv', all(), 'text/csv') },
      { label: `Download shown in Transactions (${shown.length})`, icon: 'filter', disabled: !shown.length, onClick: () => downloadBlob(`ledger-${filter.all ? 'filtered' : month}.csv`, M.toCSV(shown), 'text/csv') },
      { label: 'Save all to Files…', icon: 'save', onClick: async () => {
        const path = await ctx.saveFile({ defaultName: 'ledger.csv', extensions: ['.csv'], folder: '/Documents' });
        if (!path) return;
        await ctx.fs.write(path, all());
        ctx.toast(`Saved ${ctx.paths.basename(path)}`);
      } },
    ]);
  };

  // ---------------------------------------------------------------- render

  const form = (draft, onChange, onSubmit, extra) => html`<${TxForm} draft=${draft} onChange=${onChange} onSubmit=${onSubmit} categories=${categories} accounts=${accounts} payees=${payees} history=${history} ...${extra}>${extra.buttons}<//>`;
  const editForm = (item) => html`<div class="ledger-editing" key=${item.id} ref=${editBox} onKeyDown=${(e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeEdit(); } }}>
    ${form(edit.draft, (draft) => setEdit({ ...edit, draft }), saveEdit, { id: 'ledger-edit', submitLabel: 'Save', recurring: edit.rule ? true : rules.some((r) => r.id === txs.find((t) => t.id === edit.id)?.recurring) ? false : undefined, transfers: edit.draft.kind === 'transfer', buttons: html`
      <${Button} onClick=${closeEdit}>Cancel<//>
      <${Button} variant="danger" icon="trash-2" onClick=${() => remove(item.id, edit.rule ? ruleCol : txCol)}>Delete<//>` })}
    ${problem && html`<div class="ledger-problem" role="alert">${problem}</div>`}
    ${!edit.rule && html`<${Roots} ctx=${ctx} item=${docRef('transactions', item.id)} />`}
  </div>`;
  const colorOf = (name) => categories.find((c) => c.name === name)?.color || 'var(--muted)';
  const row = (t, rule) => (edit?.id === t.id ? editForm(t) : html`<div class="ledger-row" key=${t.id} data-id=${t.id}
      onContextMenu=${(e) => ctx.contextMenu(e, [
        { label: 'Edit', icon: 'pencil', onClick: () => startEdit(t, rule) },
        !rule && !t.transfer && { label: 'Duplicate', icon: 'copy', onClick: () => { const { id, createdAt, updatedAt, recurring, ...d } = t; txCol.create(d); } },
        { label: 'Delete', icon: 'trash-2', danger: true, onClick: () => remove(t.id, rule ? ruleCol : txCol) },
      ].filter(Boolean))}>
    <button type="button" class="ledger-rowmain" title="Edit" onClick=${() => startEdit(t, rule)}
      onKeyDown=${(e) => { if (e.key === 'Delete') { e.preventDefault(); remove(t.id, rule ? ruleCol : txCol); } }}>
      <span class="ledger-dot" style=${`background:${colorOf(t.category)}`}></span>
      <span class="ledger-what"><strong class="ellipsis">${t.payee || t.category || 'Uncategorised'}</strong>
        <span class="muted small ellipsis">${[t.category || 'Uncategorised', t.account, rule ? `${t.every}, next ${fmt.date(new Date(t.next + 'T12:00'))}` : t.note].filter(Boolean).join(' · ')}</span></span>
      ${(rule || t.recurring) && html`<${Icon} name="repeat" size=${14} class="muted" />`}
      <span class=${cls('ledger-amount', t.amount > 0 && 'in')}>${cash(t.amount, true)}</span>
    </button>
    <${IconButton} icon="trash-2" size=${15} title=${`Delete ${t.payee || t.category}`} onClick=${() => remove(t.id, rule ? ruleCol : txCol)} />
  </div>`);

  const listView = () => {
    const days = [...new Set(shown.map((t) => t.date))];
    const names = [...new Set([...categories.map((c) => c.name), ...txs.map((t) => t.category || 'Uncategorised')])];
    return html`
      <div class="card ledger-addcard">
        ${form(add, setAdd, submitAdd, { id: 'ledger-add', submitLabel: 'Add', amountRef, transfers: true })}
        ${problem && !edit && html`<div class="ledger-problem" role="alert">${problem}</div>`}
      </div>
      <div class="ledger-filters">
        <${SearchBox} value=${filter.q} onInput=${(v) => setFilter({ ...filter, q: v })} placeholder="Search transactions" />
        <select class="input" aria-label="Filter by category" value=${filter.category} onChange=${(e) => setFilter({ ...filter, category: e.target.value })}>
          <option value="">All categories</option>${names.map((n) => html`<option key=${n} value=${n}>${n}</option>`)}</select>
        <select class="input" aria-label="Filter by account" value=${filter.account} onChange=${(e) => setFilter({ ...filter, account: e.target.value })}>
          <option value="">All accounts</option>${accounts.map((a) => html`<option key=${a.id} value=${a.name}>${a.name}</option>`)}</select>
        <label class="row small"><input type="checkbox" checked=${filter.all} onChange=${(e) => setFilter({ ...filter, all: e.target.checked })} /> All months</label>
        ${(filter.q || filter.category || filter.account || filter.all) && html`<${Button} small onClick=${() => setFilter({ q: '', category: '', account: '', all: false })}>Clear filters<//>`}
      </div>
      <div class="ledger-totals muted small" role="status">${shown.length} shown · in ${cash(M.sum(shown.filter((t) => t.amount > 0 && !t.transfer)))} · out ${cash(-M.sum(shown.filter((t) => t.amount < 0 && !t.transfer)))} · net ${cash(M.sum(shown), true)}</div>
      ${days.map((d) => html`<div class="ledger-day" key=${d}>
        <div class="ledger-dayhead"><span>${new Date(d + 'T12:00').toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}</span><span>${cash(M.sum(shown.filter((t) => t.date === d)), true)}</span></div>
        ${shown.filter((t) => t.date === d).map((t) => row(t))}
      </div>`)}
      ${ready && !shown.length && html`<${EmptyState} icon="receipt" title=${txs.length ? 'Nothing matches here' : 'No transactions yet'} hint=${txs.length ? 'Try another month, clear the filters or tick “All months”.' : isTouch() ? 'Fill in an amount above and tap Add, or import a CSV file.' : 'Fill in an amount above and press Enter, or import a CSV file.'} />`}`;
  };

  const recurringView = () => html`
    <div class="row wrap"><h3 class="grow">Recurring entries</h3>
      ${!ruleAdd && html`<${Button} icon="plus" variant="primary" onClick=${() => { setProblem(''); setRuleAdd({ ...emptyDraft(today), every: 'monthly' }); }}>New recurring entry<//>`}</div>
    <p class="muted small">Each one is added to your transactions on its date, including dates that passed while Ledger was closed.</p>
    ${ruleAdd && html`<div class="card ledger-addcard">
      ${form(ruleAdd, setRuleAdd, () => once(async () => {
        const { value, every, error } = readDraft(ruleAdd, categories, accounts);
        if (error) return setProblem(error);
        await ruleCol.create(ruleFrom(value, every || 'monthly', value.date));
        setRuleAdd(null);
        setProblem('');
      }), { id: 'ledger-rule', submitLabel: 'Save recurring', recurring: true, buttons: html`<${Button} onClick=${() => { setRuleAdd(null); setProblem(''); }}>Cancel<//>` })}
      ${problem && html`<div class="ledger-problem" role="alert">${problem}</div>`}
    </div>`}
    <div class="ledger-day">${rules.map((r) => row(r, true))}</div>
    ${ready && !rules.length && !ruleAdd && html`<${EmptyState} icon="repeat" title="Nothing repeats yet" hint="Rent, salary or a subscription: add it once and Ledger enters it each time." />`}`;

  const shared = { ctx, txs, budgets, rules, accounts, categories, month, today, cash, currency, colorOf };
  return html`<div class="app ledger">
    <div class="toolbar">
      <${Segmented} options=${TABS} value=${tab} onChange=${(t) => { setTab(t); setEdit(null); setProblem(''); }} />
      <div class="spacer"></div>
      <div class="ledger-monthnav">
        <${IconButton} icon="chevron-left" title="Previous month" onClick=${() => setMonth(M.addMonths(month, -1))} />
        <strong>${M.monthName(month)}</strong>
        <${IconButton} icon="chevron-right" title="Next month" onClick=${() => setMonth(M.addMonths(month, 1))} />
        ${month !== M.monthOf(today) && html`<${Button} small onClick=${() => setMonth(M.monthOf(today))}>This month<//>`}
      </div>
      <${Button} icon="upload" variant="ghost" title="Import CSV" onClick=${importMenu}><span class="ledger-word">Import</span><//>
      <${Button} icon="download" variant="ghost" title="Export CSV" onClick=${exportMenu}><span class="ledger-word">Export</span><//>
      <input ref=${filePick} type="file" accept=".csv,text/csv" class="hidden" aria-label="CSV file"
        onChange=${async (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) importText(await f.text(), f.name); }} />
    </div>
    <div class="app-main ledger-main">
      ${!ready ? null
        : tab === 'tx' ? listView()
        : tab === 'recurring' ? recurringView()
        : tab === 'budgets' ? html`<${Budgets} ...${shared} budgetCol=${budgetCol} />`
        : tab === 'accounts' ? html`<${Accounts} ...${shared} cols=${{ txCol, budgetCol, ruleCol, accountCol, categoryCol }} setCurrency=${setCurrency} />`
        : html`<${Overview} ...${shared} setMonth=${setMonth} showCategory=${(name) => { setFilter({ q: '', category: name, account: '', all: false }); setTab('tx'); }} setTab=${setTab} />`}
    </div>
  </div>`;
}

export default function mount(el, ctx) {
  if (!document.getElementById('css-ledger')) document.head.append(Object.assign(document.createElement('link'), { id: 'css-ledger', rel: 'stylesheet', href: '/apps/ledger/style.css' }));
  render(html`<${Ledger} ctx=${ctx} />`, el);
  return () => render(null, el);
}
