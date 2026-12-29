// The entry form used for new and edited transactions and recurring entries.
import { html, Button, Segmented, cls } from '@os/ui';
import { parseAmount, validDate } from './model.js';

export const emptyDraft = (date) => ({ kind: 'expense', date, amount: '', category: '', payee: '', note: '', account: '', every: '' });
export const draftOf = (t, date = t.date) => ({ kind: t.amount > 0 ? 'income' : 'expense', date, amount: Math.abs(t.amount).toFixed(2), category: t.category || '', payee: t.payee || '', note: t.note || '', account: t.account || '', every: t.every || '' });

/** The fields to store, or a sentence saying what is wrong. */
export function readDraft(d, categories, accounts) {
  const amount = parseAmount(d.amount);
  if (!Number.isFinite(amount) || !amount) return { error: 'Enter an amount such as 12.50.' };
  if (!validDate(d.date)) return { error: 'Choose a date.' };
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

export function TxForm({ id, draft, onChange, onSubmit, categories, accounts, payees = [], history = [], recurring, amountRef, submitLabel, children }) {
  const set = (patch) => onChange({ ...draft, ...patch });
  const names = withCurrent(categories.filter((c) => c.kind === draft.kind).map((c) => c.name), draft.category);
  // Picking a payee used before fills in its category and account.
  const setPayee = (payee) => {
    const last = !draft.category && history.find((t) => (t.payee || '').toLowerCase() === payee.trim().toLowerCase() && (t.amount > 0) === (draft.kind === 'income'));
    set(last ? { payee, category: last.category, account: draft.account || last.account } : { payee });
  };
  const field = (label, control, extra) => html`<label class=${cls('ledger-field', extra)}><span>${label}</span>${control}</label>`;
  return html`<form class="ledger-form" aria-label=${submitLabel} onSubmit=${(e) => { e.preventDefault(); onSubmit(); }}>
    <div class="ledger-field"><span>Type</span><${Segmented} options=${[{ value: 'expense', label: 'Expense' }, { value: 'income', label: 'Income' }]} value=${draft.kind} onChange=${(kind) => kind !== draft.kind && set({ kind, category: '' })} /></div>
    ${field('Amount', html`<input ref=${amountRef} class="input" inputmode="decimal" autocomplete="off" aria-label="Amount" placeholder="0.00" value=${draft.amount} onInput=${(e) => set({ amount: e.target.value })} />`, 'ledger-amountfield')}
    ${field(recurring ? 'Next date' : 'Date', html`<input class="input" type="date" aria-label=${recurring ? 'Next date' : 'Date'} value=${draft.date} onInput=${(e) => set({ date: e.target.value })} />`)}
    ${field('Payee', html`<input class="input" aria-label="Payee" maxlength="120" list=${id + '-payees'} autocomplete="off" placeholder=${draft.kind === 'income' ? 'Who paid you' : 'Where it went'} value=${draft.payee} onInput=${(e) => setPayee(e.target.value)} />`, 'ledger-grow')}
    <datalist id=${id + '-payees'}>${payees.map((p) => html`<option key=${p} value=${p}></option>`)}</datalist>
    ${field('Category', html`<select class="input" aria-label="Category" value=${draft.category || names[0] || ''} onChange=${(e) => set({ category: e.target.value })}>${names.map((n) => html`<option key=${n} value=${n}>${n}</option>`)}</select>`)}
    ${field('Account', html`<select class="input" aria-label="Account" value=${draft.account || accounts[0]?.name || ''} onChange=${(e) => set({ account: e.target.value })}>${withCurrent(accounts.map((a) => a.name), draft.account).map((n) => html`<option key=${n} value=${n}>${n}</option>`)}</select>`)}
    ${field('Note', html`<input class="input" aria-label="Note" maxlength="300" value=${draft.note} onInput=${(e) => set({ note: e.target.value })} />`, 'ledger-grow')}
    ${recurring !== false && field('Repeats', html`<select class="input" aria-label="Repeats" value=${draft.every} onChange=${(e) => set({ every: e.target.value })}>
      ${!recurring && html`<option value="">Never</option>`}<option value="weekly">Weekly</option><option value="monthly">Monthly</option><option value="yearly">Yearly</option></select>`)}
    <div class="ledger-formactions"><${Button} variant="primary" onClick=${onSubmit}>${submitLabel}<//>${children}<button type="submit" class="hidden" tabindex="-1" aria-hidden="true">submit</button></div>
  </form>`;
}
