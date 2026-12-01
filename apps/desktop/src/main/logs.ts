import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { format } from 'node:util';

const MAX_BYTES = 1024 * 1024;

/** Masks anything that looks like a credential. Chat content never goes to the log. */
export const redact = (s: string) =>
  s
    .replace(/\b(sk|pk|rk|zb|gsk|xai|key|ghp|github_pat)[-_][A-Za-z0-9_-]{8,}/gi, '$1-…[redacted]')
    .replace(/(bearer|x-api-key|api[-_]?key|authorization)(["':=\s]+)(?:bearer\s+)?[^\s"',}]+/gi, '$1$2[redacted]')
    .replace(/\bAIza[0-9A-Za-z_-]{20,}/g, 'AIza…[redacted]');

/** Mirrors main-process warnings and errors into <userData>/logs/main.log (rotated at 1 MB). */
export function startLogging(dir: string): { file: string; tail: (lines: number) => string } {
  mkdirSync(dir, { recursive: true });
  const file = join(dir, 'main.log');
  const write = (level: string, args: unknown[]) => {
    try {
      if (existsSync(file) && statSync(file).size > MAX_BYTES) renameSync(file, `${file}.1`);
      appendFileSync(file, `${new Date().toISOString()} ${level} ${redact(format(...args))}\n`);
    } catch {
      /* logging must never break the app */
    }
  };
  for (const level of ['warn', 'error'] as const) {
    const original = console[level].bind(console);
    console[level] = (...args: unknown[]) => {
      write(level.toUpperCase(), args);
      original(...args);
    };
  }
  process.on('uncaughtExceptionMonitor', (err) => write('FATAL', [err]));
  return {
    file,
    tail: (lines) => (existsSync(file) ? readFileSync(file, 'utf8').trimEnd().split('\n').slice(-lines).join('\n') : ''),
  };
}
