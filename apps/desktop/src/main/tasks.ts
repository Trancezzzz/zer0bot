import type { ScheduledTask } from '@zer0bot/core';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** The most recent time (<= now, local time) this task was scheduled to run. */
export function lastSlot(task: Pick<ScheduledTask, 'every' | 'time' | 'day'>, now: Date): Date {
  const [h = 0, m = 0] = task.time.split(':').map(Number);
  const slot = new Date(now);
  slot.setSeconds(0, 0);
  if (task.every === 'hour') {
    slot.setMinutes(m);
    if (slot > now) slot.setTime(slot.getTime() - HOUR);
    return slot;
  }
  slot.setHours(h, m);
  if (slot > now) slot.setDate(slot.getDate() - 1);
  const ok = (d: Date) => (task.every === 'weekday' ? d.getDay() >= 1 && d.getDay() <= 5 : task.every === 'week' ? d.getDay() === (task.day ?? 1) : true);
  while (!ok(slot)) slot.setDate(slot.getDate() - 1);
  return slot;
}

/**
 * Enabled tasks whose latest slot came after their last run (or creation). A slot missed while the
 * computer slept runs once on wake, never a backlog. A slot older than a day is skipped as stale.
 */
export function dueTasks(tasks: ScheduledTask[], now: Date): ScheduledTask[] {
  return tasks.filter((t) => {
    if (!t.enabled) return false;
    const slot = lastSlot(t, now).getTime();
    return slot > (t.lastRun ?? t.createdAt) && now.getTime() - slot < DAY;
  });
}

/** Human summary for the list, e.g. "Every weekday at 08:00". */
export function describeSchedule(t: Pick<ScheduledTask, 'every' | 'time' | 'day'>): string {
  const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  if (t.every === 'hour') return `Every hour at :${t.time.split(':')[1] ?? '00'}`;
  if (t.every === 'week') return `Every ${days[t.day ?? 1]} at ${t.time}`;
  return `Every ${t.every === 'weekday' ? 'weekday' : 'day'} at ${t.time}`;
}
