import { clipboard, Notification, shell } from 'electron';
import type { ScheduledTask } from '@zer0bot/core';
import type { Tool } from '@zer0bot/tools';
import { describeSchedule } from './tasks';

type TaskInput = Omit<ScheduledTask, 'id' | 'lastRun' | 'createdAt'>;

/**
 * Tools that act on this computer and inside zer0bot. Anything that changes something or reads
 * private data asks first (risk != none), unless the user marks the tool as trusted.
 */
export function desktopTools(deps: { botId: string | null; tasks: () => ScheduledTask[]; saveTask: (t: TaskInput) => string }): Tool[] {
  const openUrl: Tool<{ url: string }> = {
    name: 'open_url',
    title: 'Open a link in your browser',
    risk: 'external',
    description: 'Open a web page in the user’s default browser (for things they should see or do themselves: a map, a checkout, a video).',
    parameters: { type: 'object', properties: { url: { type: 'string', description: 'http(s) URL' } }, required: ['url'] },
    async run({ url }) {
      let u: URL;
      try {
        u = new URL(String(url));
      } catch {
        return { content: `Not a valid URL: ${String(url)}`, isError: true };
      }
      if (u.protocol !== 'https:' && u.protocol !== 'http:') return { content: 'Only http(s) links can be opened.', isError: true };
      await shell.openExternal(u.toString());
      return { content: `Opened ${u.toString()} in the browser.` };
    },
  };
  const clipboardRead: Tool<Record<string, never>> = {
    name: 'clipboard_read',
    title: 'Read your clipboard',
    risk: 'external',
    description: 'Read the text on the user’s clipboard (when they say “this”, “what I copied” and so on).',
    parameters: { type: 'object', properties: {} },
    async run() {
      const text = await clipboard.readText();
      if (text) return { content: text.slice(0, 50_000) };
      return { content: (await clipboard.has('image/png')) ? 'The clipboard holds an image; ask the user to paste it into the chat.' : 'The clipboard is empty.' };
    },
  };
  const clipboardWrite: Tool<{ text: string }> = {
    name: 'clipboard_write',
    title: 'Copy to your clipboard',
    risk: 'execute',
    description: 'Put text on the user’s clipboard so they can paste it elsewhere.',
    parameters: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] },
    async run({ text }) {
      await clipboard.writeText(String(text));
      return { content: `Copied ${String(text).length} characters to the clipboard.` };
    },
  };
  const notify: Tool<{ title: string; body?: string }> = {
    name: 'notify',
    title: 'Desktop notification',
    risk: 'none',
    description: 'Show a desktop notification (e.g. when a long job finishes, or for something time-sensitive).',
    parameters: { type: 'object', properties: { title: { type: 'string' }, body: { type: 'string' } }, required: ['title'] },
    async run({ title, body }) {
      if (!Notification.isSupported()) return { content: 'Notifications aren’t available on this system.', isError: true };
      new Notification({ title: String(title).slice(0, 100), body: String(body ?? '').slice(0, 300) }).show();
      return { content: 'Notification shown.' };
    },
  };
  const listTasks: Tool<Record<string, never>> = {
    name: 'list_tasks',
    title: 'List scheduled tasks',
    risk: 'none',
    description: 'List the user’s scheduled tasks (prompts zer0bot runs on its own).',
    parameters: { type: 'object', properties: {} },
    async run() {
      const all = deps.tasks();
      return { content: all.length ? all.map((t) => `- ${t.name}: ${describeSchedule(t)}${t.enabled ? '' : ' (paused)'}: “${t.prompt.slice(0, 120)}”`).join('\n') : 'No scheduled tasks yet.' };
    },
  };
  const scheduleTask: Tool<{ name: string; prompt: string; every: string; time: string; day?: number; research?: boolean }> = {
    name: 'schedule_task',
    title: 'Schedule a recurring task',
    risk: 'execute',
    description:
      'Make this bot run a prompt on a schedule, in a new chat each time, with a notification (e.g. a daily news brief, a weekly summary, an hourly check). The prompt runs later on its own, so make it self-contained.',
    parameters: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Short title, e.g. "Morning news brief"' },
        prompt: { type: 'string', description: 'What to do each time' },
        every: { type: 'string', enum: ['hour', 'day', 'weekday', 'week'] },
        time: { type: 'string', description: 'HH:MM in 24-hour local time (for hourly, only the minutes count)' },
        day: { type: 'number', description: 'Weekly only: 0 = Sunday … 6 = Saturday' },
        research: { type: 'boolean', description: 'Run as deep research (slower, cited report)' },
      },
      required: ['name', 'prompt', 'every', 'time'],
    },
    async run({ name, prompt, every, time, day, research }) {
      if (!deps.botId) return { content: 'Tasks belong to a bot; this chat has none.', isError: true };
      if (!['hour', 'day', 'weekday', 'week'].includes(every)) return { content: 'every must be hour, day, weekday or week.', isError: true };
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(String(time))) return { content: 'time must be HH:MM (24-hour).', isError: true };
      const task: TaskInput = {
        name: String(name).slice(0, 80),
        prompt: String(prompt).slice(0, 20_000),
        botId: deps.botId,
        every: every as TaskInput['every'],
        time: String(time),
        day: every === 'week' ? Math.min(6, Math.max(0, Math.round(Number(day ?? 1)))) : null,
        enabled: true,
        research: research === true,
      };
      deps.saveTask(task);
      return { content: `Scheduled “${task.name}”: ${describeSchedule(task)}. The user can change it in Settings → Scheduled tasks.` };
    },
  };
  return [openUrl, clipboardRead, clipboardWrite, notify, listTasks, scheduleTask] as Tool[];
}
