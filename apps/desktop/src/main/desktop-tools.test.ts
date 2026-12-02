import { describe, expect, it } from 'vitest';
import type { ScheduledTask } from '@zer0bot/core';
import { desktopTools } from './desktop-tools';

const ctx = { signal: new AbortController().signal };

describe('desktop tools', () => {
  it('schedule_task saves a valid task for this bot and rejects bad schedules', async () => {
    const saved: Omit<ScheduledTask, 'id' | 'lastRun' | 'createdAt'>[] = [];
    const tools = desktopTools({ botId: 'bot-1', tasks: () => [], saveTask: (t) => (saved.push(t), 'id') });
    const schedule = tools.find((t) => t.name === 'schedule_task')!;
    expect(schedule.risk).not.toBe('none'); // the user approves new recurring work
    const ok = await schedule.run({ name: 'News', prompt: 'Top AI news with sources', every: 'week', time: '08:30', day: 5 }, ctx);
    expect(ok.content).toContain('Every Friday at 08:30');
    expect(saved).toEqual([{ name: 'News', prompt: 'Top AI news with sources', botId: 'bot-1', every: 'week', time: '08:30', day: 5, enabled: true, research: false }]);
    expect(await schedule.run({ name: 'x', prompt: 'y', every: 'monthly', time: '08:30' }, ctx)).toMatchObject({ isError: true });
    expect(await schedule.run({ name: 'x', prompt: 'y', every: 'day', time: '8am' }, ctx)).toMatchObject({ isError: true });
    expect(saved).toHaveLength(1);
  });

  it('open_url only opens web links', async () => {
    const open = desktopTools({ botId: null, tasks: () => [], saveTask: () => '' }).find((t) => t.name === 'open_url')!;
    expect(await open.run({ url: 'file:///C:/Windows/system32' }, ctx)).toMatchObject({ isError: true });
    expect(await open.run({ url: 'not a url' }, ctx)).toMatchObject({ isError: true });
  });
});
