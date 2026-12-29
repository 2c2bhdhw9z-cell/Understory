// Changes to alarms and timers, each kept in step with the server reminders that ring when the app is closed.
import { useState, useEffect, fmt } from '@os/ui';
import { nextOccurrence, daysText, span, PHASES } from './time.js';

/** Re-renders only the component that shows moving time, never the forms around it. */
export function useTick(ms = 1000) {
  const [, set] = useState(0);
  useEffect(() => { const t = setInterval(() => set((n) => n + 1), ms); return () => clearInterval(t); }, [ms]);
  return Date.now();
}

export function makeActions(ctx, alarmsCol, timersCol) {
  let chain = Promise.resolve();
  // One change at a time, so a quick off-and-on never leaves a stale reminder behind.
  const queued = (fn) => (chain = chain.then(fn).catch((e) => { ctx.toast('Could not save: ' + e.message); }));

  const dropReminders = async (prefix) => {
    const all = await ctx.reminders.list();
    for (const r of all) if (r.id === prefix || r.id.startsWith(prefix + '.')) await ctx.reminders.remove(r.id);
  };

  const syncAlarm = async (a) => {
    const prefix = `clock.alarm.${a.id}`;
    await dropReminders(prefix);
    if (!a.enabled) return;
    const base = { title: a.label || 'Alarm', body: `Alarm · ${fmt.time(new Date().setHours(...a.time.split(':').map(Number), 0, 0))} · ${daysText(a.days)}`, args: { tab: 'alarms', id: a.id } };
    for (const day of a.days) await ctx.reminders.set(`${prefix}.${day}`, { ...base, at: nextOccurrence(a.time, [day]), repeat: 'weekly' });
    if (a.snoozed) await ctx.reminders.set(`${prefix}.snooze`, { ...base, body: 'Snoozed alarm', at: Math.max(a.nextAt, Date.now() + 500) });
    else if (!a.days.length && a.nextAt > Date.now()) await ctx.reminders.set(prefix, { ...base, at: a.nextAt });
  };

  const syncTimer = async (t) => {
    const id = `clock.timer.${t.id}`;
    if (t.state === 'running' && t.endsAt > Date.now()) await ctx.reminders.set(id, { at: t.endsAt, title: `${t.name} — time’s up`, body: `Your ${span(t.duration)} timer has finished.`, args: { tab: 'timers', id: t.id } });
    else await dropReminders(id);
  };

  const alarmPatch = (id, patch) => queued(async () => syncAlarm(await alarmsCol.update(id, patch)));
  const timerPatch = (id, patch) => queued(async () => syncTimer(await timersCol.update(id, patch)));
  const arm = (a) => (a.enabled ? nextOccurrence(a.time, a.days) : null);

  return {
    saveAlarm(data, id) {
      const full = { ...data, snoozed: false, nextAt: arm(data) };
      return queued(async () => syncAlarm(id ? await alarmsCol.update(id, full) : await alarmsCol.create(full)));
    },
    toggleAlarm: (a, enabled) => alarmPatch(a.id, { enabled, snoozed: false, nextAt: arm({ ...a, enabled }) }),
    stopAlarm: (a) => (a.days.length ? alarmPatch(a.id, { snoozed: false, nextAt: nextOccurrence(a.time, a.days) }) : alarmPatch(a.id, { enabled: false, snoozed: false, nextAt: null })),
    snoozeAlarm: (a, minutes) => alarmPatch(a.id, { enabled: true, snoozed: true, nextAt: Date.now() + minutes * 60000 }),
    removeAlarm(a) {
      queued(async () => { await alarmsCol.remove(a.id); await dropReminders(`clock.alarm.${a.id}`); });
      ctx.toast(`Deleted the ${a.time} alarm`, { action: 'Undo', onAction: () => queued(async () => syncAlarm(await alarmsCol.create({ ...a, nextAt: arm(a), snoozed: false }))) });
    },

    addTimer: (name, duration) => queued(async () => syncTimer(await timersCol.create({ name, duration, remaining: duration, endsAt: Date.now() + duration, state: 'running' }))),
    startTimer(t) {
      const left = t.state === 'paused' ? t.remaining : t.duration;
      return timerPatch(t.id, { state: 'running', endsAt: Date.now() + left, remaining: left });
    },
    pauseTimer: (t) => timerPatch(t.id, { state: 'paused', remaining: Math.max(0, t.endsAt - Date.now()), endsAt: null }),
    resetTimer: (t) => timerPatch(t.id, { state: 'idle', remaining: t.duration, endsAt: null }),
    addMinute(t) {
      if (t.state === 'paused') return timerPatch(t.id, { remaining: t.remaining + 60000 });
      return timerPatch(t.id, { state: 'running', endsAt: Math.max(Date.now(), t.endsAt || 0) + 60000 });
    },
    removeTimer(t) {
      queued(async () => { await timersCol.remove(t.id); await dropReminders(`clock.timer.${t.id}`); });
      ctx.toast(`Deleted “${t.name}”`, { action: 'Undo', onAction: () => queued(async () => syncTimer(await timersCol.create(t))) });
    },

    /** The single reminder for whatever focus phase is running now. */
    syncFocus(focus) {
      return queued(async () => {
        if (focus.state !== 'running') return dropReminders('clock.focus');
        const done = focus.phase === 'focus';
        await ctx.reminders.set('clock.focus', { at: focus.endsAt, title: done ? 'Focus session done' : 'Break over', body: done ? `${focus.label || 'Focus'} — time for a break.` : `${PHASES[focus.phase]} finished. Ready to focus again?`, args: { tab: 'focus' } });
      });
    },
  };
}
