// The entry form used for new and edited transactions and recurring entries.
import { html, Button, Segmented, cls } from '@os/ui';
import { parseAmount, validDate } from './model.js';

export const emptyDraft = (date) => ({ kind: 'expense', date, amount: '', category: '', payee: '', note: '', account: '', to: '', every: '' });
export const draftOf = (t, date = t.date) => ({ kind: t.amount > 0 ? 'income' : 'expense', date, amount: Math.abs(t.amount).toFixed(2), category: t.category || '', payee: t.payee || '', note: t.note || '', account: t.account || '', to: '', every: t.every || '' });

/** The fields to store, or a sentence saying what is wrong. */
export function readDraft(d, categories, accounts) {
  const amount = parseAmount(d.amount);
  if (!Number.isFinite(amount) || !amount) return { error: 'Enter an amount such as 12.50.' };
  if (!validDate(d.date) || d.date < '1900') return { error: 'Choose a date.' };
  if (d.every && d.date < `${new Date().getFullYear() - 5}`) return { error: 'A recurring entry can start at most five years back.' };
  if (d.kind === 'transfer') {
    const from = d.account || accounts[0]?.name;
    const to = d.to || accounts.find((a) => a.name !== from)?.name;
    if (!to || to === from) return { error: 'Choose two different accounts.' };
    return { transfer: { date: d.date, amount: Math.abs(amount), from, to, note: d.note.trim() } };
  }
  const of = categories.filter((c) => c.kind === d.kind);
  return {
    value: {
      date: d.date, amount: d.kind === 'income' ? Math.abs(amount) : -Math.abs(amount), category: d.category || of[0]?.name || '',
      payee: d.payee.trim(), note: d.note.trim(), account: d.account || accounts[0]?.name || '',
    },
    every: d.every,
  };
}

const withCurrent = (names, value) => (value && !names.includes(value) ? [value, ...names] : names);

export function TxForm({ id, draft, onChange, onSubmit, categories, accounts, payees = [], history = [], recurring, transfers, amountRef, submitLabel, children }) {
  const moving = draft.kind === 'transfer';
  const from = draft.account || accounts[0]?.name || '';
  const set = (patch) => onChange({ ...draft, ...patch });
  const names = withCurrent(categories.filter((c) => c.kind === draft.kind).map((c) => c.name), draft.category);
  // A payee used before fills in its category and account. A choice made by hand is never replaced, and a guess
  // made on the way ("Uber" while typing "Uber Eats") is taken back when the name goes on to differ.
  const setPayee = (payee) => {
    const last = history.find((t) => (t.payee || '').toLowerCase() === payee.trim().toLowerCase() && (t.amount > 0) === (draft.kind === 'income'));
    const patch = { payee, guessed: { ...draft.guessed } };
    for (const key of ['category', 'account']) {
      if (draft[key] && !draft.guessed?.[key]) continue;
      patch[key] = last?.[key] || '';
      patch.guessed[key] = !!last;
    }
    set(patch);
  };
  const choose = (key, value) => set({ [key]: value, guessed: { ...draft.guessed, [key]: false } });
  const field = (label, control, extra) => html`<label class=${cls('ledger-field', extra)}><span>${label}</span>${control}</label>`;
  return html`<form class="ledger-form" aria-label=${submitLabel} onSubmit=${(e) => { e.preventDefault(); onSubmit(); }}>
    <div class="ledger-field"><span>Type</span><${Segmented} options=${[{ value: 'expense', label: 'Expense' }, { value: 'income', label: 'Income' }, ...(transfers && accounts.length > 1 ? [{ value: 'transfer', label: 'Transfer' }] : [])]} value=${draft.kind} onChange=${(kind) => kind !== draft.kind && set({ kind, category: '' })} /></div>
    ${field('Amount', html`<input ref=${amountRef} class="input" inputmode="decimal" autocomplete="off" aria-label="Amount" placeholder="0.00" value=${draft.amount} onInput=${(e) => set({ amount: e.target.value })} />`, 'ledger-amountfield')}
    ${field(recurring ? 'Next date' : 'Date', html`<input class="input" type="date" aria-label=${recurring ? 'Next date' : 'Date'} value=${draft.date} onInput=${(e) => set({ date: e.target.value })} />`)}
    ${!moving && field('Payee', html`<input class="input" aria-label="Payee" maxlength="120" list=${id + '-payees'} autocomplete="off" placeholder=${draft.kind === 'income' ? 'Who paid you' : 'Where it went'} value=${draft.payee} onInput=${(e) => setPayee(e.target.value)} />`, 'ledger-grow')}
    <datalist id=${id + '-payees'}>${payees.map((p) => html`<option key=${p} value=${p}></option>`)}</datalist>
    ${!moving && field('Category', html`<select class="input" aria-label="Category" value=${draft.category || names[0] || ''} onChange=${(e) => choose('category', e.target.value)}>${names.map((n) => html`<option key=${n} value=${n}>${n}</option>`)}</select>`)}
    ${field(moving ? 'From account' : 'Account', html`<select class="input" aria-label=${moving ? 'From account' : 'Account'} value=${from} onChange=${(e) => choose('account', e.target.value)}>${withCurrent(accounts.map((a) => a.name), draft.account).map((n) => html`<option key=${n} value=${n}>${n}</option>`)}</select>`)}
    ${moving && field('To account', html`<select class="input" aria-label="To account" value=${draft.to || accounts.find((a) => a.name !== from)?.name || ''} onChange=${(e) => set({ to: e.target.value })}>${accounts.map((a) => html`<option key=${a.name} value=${a.name}>${a.name}</option>`)}</select>`)}
    ${field('Note', html`<input class="input" aria-label="Note" maxlength="300" value=${draft.note} onInput=${(e) => set({ note: e.target.value })} />`, 'ledger-grow')}
    ${recurring !== false && !moving && field('Repeats', html`<select class="input" aria-label="Repeats" value=${draft.every} onChange=${(e) => set({ every: e.target.value })}>
      ${!recurring && html`<option value="">Never</option>`}<option value="weekly">Weekly</option><option value="monthly">Monthly</option><option value="yearly">Yearly</option></select>`)}
    <div class="ledger-formactions"><${Button} variant="primary" onClick=${onSubmit}>${submitLabel}<//>${children}<button type="submit" class="hidden" tabindex="-1" aria-hidden="true">submit</button></div>
  </form>`;
}
