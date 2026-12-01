import { describe, expect, it } from 'vitest';
import type { ScheduledTask } from '@zer0bot/core';
import { describeSchedule, dueTasks, lastSlot } from './tasks';

const at = (s: string) => new Date(s); // local time
const task = (p: Partial<ScheduledTask>): ScheduledTask => ({
  id: 't', name: 'News', prompt: 'Summarise the news', botId: 'b', every: 'day', time: '08:00', day: null, enabled: true, research: false, lastRun: null,
  createdAt: at('2026-12-01T00:00').getTime(), ...p,
});

describe('scheduled tasks', () => {
  it('finds the latest slot for each kind of schedule', () => {
    const now = at('2026-12-02T09:30'); // a Wednesday
    expect(lastSlot(task({}), now)).toEqual(at('2026-12-02T08:00'));
    expect(lastSlot(task({ time: '10:00' }), now)).toEqual(at('2026-12-01T10:00'));
    expect(lastSlot(task({ every: 'hour', time: '00:45' }), now)).toEqual(at('2026-12-02T08:45'));
    expect(lastSlot(task({ every: 'week', day: 1 }), now)).toEqual(at('2026-11-30T08:00')); // Monday
    expect(lastSlot(task({ every: 'weekday' }), at('2026-12-06T09:00'))).toEqual(at('2026-12-04T08:00')); // Sunday → Friday
  });

  it('runs once per slot, skips disabled and stale ones', () => {
    const now = at('2026-12-02T08:01');
    expect(dueTasks([task({})], now)).toHaveLength(1);
    expect(dueTasks([task({ lastRun: at('2026-12-02T08:00:30').getTime() })], now)).toHaveLength(0);
    expect(dueTasks([task({ enabled: false })], now)).toHaveLength(0);
    expect(dueTasks([task({ createdAt: at('2026-12-02T08:00:30').getTime() })], now)).toHaveLength(0); // created after the slot
    expect(dueTasks([task({ every: 'week', day: 4, createdAt: at('2026-11-01T00:00').getTime(), lastRun: at('2026-11-20T08:00').getTime() })], now)).toHaveLength(0); // last Thursday's slot is stale
  });

  it('describes schedules', () => {
    expect(describeSchedule(task({ every: 'weekday', time: '07:30' }))).toBe('Every weekday at 07:30');
    expect(describeSchedule(task({ every: 'week', day: 5 }))).toBe('Every Friday at 08:00');
    expect(describeSchedule(task({ every: 'hour', time: '00:15' }))).toBe('Every hour at :15');
  });
});
