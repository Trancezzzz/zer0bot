import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { format } from 'node:util';

const MAX_BYTES = 1024 * 1024;

/** Masks anything that looks like a credential. Chat content never goes to the log. */
export const redact = (s: string) =>
  s
    .replace(/\b(sk|pk|rk|zb|gsk|xai|key|ghp|github_pat)[-_][A-Za-z0-9_-]{8,}/gi, '$1-…[redacted]')
    .replace(/(bearer|x-api-key|api[-_]?key|authorization)(["':=\s]+)(?:bearer\s+)?[^\s"',}]+/gi, '$1$2[redacted]')
    .replace(/\bAIza[0-9A-Za-z_-]{20,}/g, 'AIza…[redacted]');

/** A GitHub "new issue" link prefilled with a crash's details; the user reviews it before anything is sent. */
export function crashIssueUrl(version: string, os: string, details: string): string {
  const body = ['**What were you doing when it closed?**', '', '', `zer0bot ${version} on ${os}`, '', '```', redact(details).slice(0, 3000), '```'].join('\n');
  return `https://github.com/Trancezzzz/zer0bot/issues/new?${new URLSearchParams({ title: `Crash: ${details.split('\n')[0]!.slice(0, 80)}`, body, labels: 'crash' })}`;
}

/** Mirrors main-process warnings and errors into <userData>/logs/main.log (rotated at 1 MB). */
export function startLogging(dir: string): { file: string; tail: (lines: number) => string; markCrash: (what: string) => void; takeCrash: () => string | null } {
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
  // A crash leaves a small marker (the error only, redacted) for the next launch to offer a report.
  const crashFile = join(dir, 'last-crash.txt');
  const markCrash = (what: string) => {
    try {
      writeFileSync(crashFile, redact(what).slice(0, 4000));
    } catch {
      /* best effort */
    }
  };
  process.on('uncaughtExceptionMonitor', (err) => {
    write('FATAL', [err]);
    markCrash(format(err));
  });
  return {
    file,
    markCrash,
    /** The last crash's details, once (the marker is removed). */
    takeCrash: () => {
      if (!existsSync(crashFile)) return null;
      const text = readFileSync(crashFile, 'utf8');
      rmSync(crashFile, { force: true });
      return text;
    },
    tail: (lines) => (existsSync(file) ? readFileSync(file, 'utf8').trimEnd().split('\n').slice(-lines).join('\n') : ''),
  };
}
