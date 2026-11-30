import { readdir, readFile, realpath, stat } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import type { Tool } from './types';

const MAX_FILE = 200_000;

/** Resolves `p` and proves it stays inside one of the granted folders (symlinks included). */
export async function resolveInside(roots: string[], p: string): Promise<string> {
  if (!roots.length) throw new Error('No folders are shared with zer0bot. Add one in Settings → Tools.');
  const candidates = isAbsolute(p) ? [p] : roots.map((r) => join(r, p));
  for (const c of candidates) {
    let real: string;
    try {
      real = await realpath(resolve(c));
    } catch {
      continue;
    }
    for (const root of roots) {
      const r = await realpath(root).catch(() => null);
      if (r && (real === r || real.startsWith(r.endsWith(sep) ? r : r + sep))) return real;
    }
  }
  throw new Error(`"${p}" is outside the shared folders or doesn't exist.`);
}

/** Read-only access to folders the user explicitly shared. */
export function localFiles(roots: () => string[]): Tool<{ action: 'list' | 'read'; path?: string }> {
  return {
    name: 'local_files',
    title: 'Read your shared folders',
    risk: 'none',
    description: `List or read files inside folders the user shared with zer0bot. Read-only. action "list" shows a folder's entries (default: the shared folders); action "read" returns a text file.`,
    parameters: {
      type: 'object',
      properties: { action: { type: 'string', enum: ['list', 'read'] }, path: { type: 'string', description: 'Path relative to a shared folder, or absolute inside one' } },
      required: ['action'],
    },
    async run({ action, path }) {
      try {
        const rs = roots();
        if (action === 'list' && !path) return { content: rs.length ? `Shared folders:\n${rs.join('\n')}` : 'No folders are shared yet.' };
        const target = await resolveInside(rs, String(path ?? ''));
        const info = await stat(target);
        if (action === 'list' || info.isDirectory()) {
          const entries = await readdir(target, { withFileTypes: true });
          const lines = entries.slice(0, 500).map((e) => `${e.isDirectory() ? '[dir] ' : ''}${e.name}`);
          return { content: `${target}\n${lines.join('\n')}${entries.length > 500 ? `\n… ${entries.length - 500} more` : ''}` };
        }
        if (info.size > 20 * 1024 * 1024) return { content: 'File is larger than 20 MB.', isError: true };
        const buf = await readFile(target);
        if (buf.subarray(0, 8000).includes(0)) return { content: `${relative(process.cwd(), target)} looks like a binary file.`, isError: true };
        const text = buf.toString('utf8');
        return { content: text.length > MAX_FILE ? `${text.slice(0, MAX_FILE)}\n\n[truncated]` : text };
      } catch (err) {
        return { content: err instanceof Error ? err.message : String(err), isError: true };
      }
    },
  };
}
