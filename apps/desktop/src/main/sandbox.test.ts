import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CANVAS_RUNNERS } from '@zer0bot/core';
import { copyUploads, createSandboxes, sandboxTools } from './sandbox';

const ctx = { signal: new AbortController().signal };

describe('sandbox tools', () => {
  it('asks first unless the bot has full access, and quotes paths safely', async () => {
    const seen: { command: string; input?: string }[] = [];
    const exec = async (_bot: string, command: string, o: { input?: string } = {}) => {
      seen.push({ command, input: o.input });
      return { code: 0, stdout: command.startsWith('mkdir') ? '5\n' : 'hello\n', stderr: '', timedOut: false };
    };
    const [run, write, read] = sandboxTools('b1', false, exec);
    expect(run!.risk).toBe('execute');
    expect(read!.risk).toBe('none');
    expect(sandboxTools('b1', true, exec)[0]!.risk).toBe('none');
    expect((await run!.run({ command: 'echo hello' }, ctx)).content).toBe('exit code 0\n\nstdout:\nhello');
    expect(await write!.run({ path: "it's.txt", content: 'hi!!!' }, ctx)).toEqual({ content: "Wrote 5 bytes to it's.txt" });
    expect(seen[1]).toEqual({ command: `mkdir -p "$(dirname 'it'\\''s.txt')" && cat > 'it'\\''s.txt' && wc -c < 'it'\\''s.txt'`, input: 'hi!!!' });
  });

  it('reports failures and timeouts as tool errors', async () => {
    const [run] = sandboxTools('b1', true, async () => ({ code: null, stdout: '', stderr: 'boom', timedOut: true }));
    expect(await run!.run({ command: 'sleep 999', timeout_seconds: 1 }, ctx)).toMatchObject({ isError: true, content: expect.stringContaining('Timed out after 1s') });
  });

  it('shares a file only if it exists', async () => {
    const share = sandboxTools('b1', false, async (_b, command) => ({ code: command.includes('gone') ? 1 : 0, stdout: '42\n', stderr: '', timedOut: false }))[3]!;
    expect(share.name).toBe('sandbox_share_file');
    expect((await share.run({ path: 'out/report.csv' }, ctx)).content).toBe('Shared out/report.csv (42 bytes). The user can save it from the chat.');
    expect(await share.run({ path: 'gone.txt' }, ctx)).toMatchObject({ isError: true });
  });

  it('copies attachments into /workspace/uploads with safe names', async () => {
    const written: [string, string][] = [];
    const boxes = { writeFile: async (_b: string, path: string, bytes: Buffer) => void written.push([path, bytes.toString('utf8')]) };
    const paths = await copyUploads(boxes, 'b1', [
      { type: 'file', name: '../../etc/data.csv', mimeType: 'text/csv', text: 'a,b' },
      { type: 'file', name: 'report.pdf', mimeType: 'application/pdf', text: 'extracted' },
      { type: 'image', name: 'dot.png', mimeType: 'image/png', data: Buffer.from('png').toString('base64') },
    ]);
    expect(paths).toEqual(['/workspace/uploads/data.csv', '/workspace/uploads/report.pdf.txt', '/workspace/uploads/dot.png']);
    expect(written.map((w) => w[1])).toEqual(['a,b', 'extracted', 'png']);
  });
});

// Real sandbox on this machine (WSL 2 on Windows, Docker/Podman elsewhere). Opt-in: it downloads
// Alpine Linux and creates/deletes a distro or container.
describe.runIf(process.env['ZER0BOT_SANDBOX_TEST'])('real sandbox', () => {
  it('gives the bot root, a persistent workspace and the internet, but not this computer', async () => {
    const sb = createSandboxes(mkdtempSync(join(tmpdir(), 'zer0bot-sbx-')));
    const bot = `test${Date.now().toString(36)}`;
    try {
      expect((await sb.status(bot)).backend).not.toBeNull();
      const who = await sb.exec(bot, 'whoami && pwd && cat /etc/os-release | head -1');
      expect(who.stdout).toMatch(/^root\n\/workspace\nNAME="Alpine Linux"/);
      // Exactly one shell: variables and loops behave (a regression: an extra shell once expanded them early).
      expect((await sb.exec(bot, 'x=5; for i in 1 2; do x=$((x+i)); done; echo "$x"')).stdout).toBe('8\n');
      await sb.exec(bot, 'echo persisted > note.txt');
      expect((await sb.exec(bot, 'cat /workspace/note.txt')).stdout).toBe('persisted\n');
      // No Windows drives or Windows programs inside.
      expect((await sb.exec(bot, 'ls /mnt/c 2>&1; command -v cmd.exe || echo no-interop')).stdout).toMatch(/No such file|no-interop/);
      const apk = await sb.exec(bot, 'apk add --no-progress -q jq && echo \'{"a":1}\' | jq .a', { timeoutMs: 180_000 });
      expect(apk.stdout.trim()).toBe('1');
      expect((await sb.status(bot)).exists).toBe(true);
      // Files in and out (binary-safe), listing, and the activity log.
      const blob = Buffer.from([0, 1, 2, 250, 255, 10]);
      await sb.writeFile(bot, '/workspace/in/data.bin', blob);
      expect(await sb.readFile(bot, '/workspace/in/data.bin')).toEqual(blob);
      expect((await sb.list(bot, '/workspace')).map((f) => [f.name, f.dir])).toEqual([['in', true], ['note.txt', false]]);
      const log = sb.activity(bot);
      expect(log.map((e) => e.command)).toContain('echo persisted > note.txt');
      expect(log.every((e) => !e.running && e.source === 'bot')).toBe(true);
      expect(log.some((e) => e.command.startsWith('base64'))).toBe(false); // plumbing isn't logged
    } finally {
      await sb.remove(bot);
    }
    expect((await sb.status(bot)).exists).toBe(false);
  }, 600_000);
});

describe.runIf(process.env['ZER0BOT_SANDBOX_TEST'])('canvas runners', () => {
  it('runs Python, installing it on first use', async () => {
    const sb = createSandboxes(mkdtempSync(join(tmpdir(), 'zer0bot-sbx-')));
    const bot = `run${Date.now().toString(36)}`;
    try {
      await sb.writeFile(bot, '/workspace/.canvas/main.py', Buffer.from('print(sum(range(10)))'));
      const r = await sb.exec(bot, `cd /workspace/.canvas && ${CANVAS_RUNNERS['python']!.cmd}`, { timeoutMs: 300_000 });
      expect(r.stdout.trim()).toBe('45');
    } finally {
      await sb.remove(bot);
    }
  }, 600_000);
});

