import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { crashIssueUrl, redact, startLogging } from './logs';

describe('logs', () => {
  it('redacts credentials', () => {
    const s = redact('key sk-proj-abcdefghijklmnop, header Authorization: Bearer xyz123, {"apiKey":"secret-value"} AIzaSyA1234567890abcdefghijk');
    expect(s).not.toMatch(/abcdefghijklmnop|xyz123|secret-value|AIzaSyA1234567890/);
    expect(s).toContain('[redacted]');
  });

  it('mirrors warnings into the log file, redacted', () => {
    const log = startLogging(mkdtempSync(join(tmpdir(), 'z0-log-')));
    console.warn('provider failed with key sk-test-1234567890abcdef');
    expect(log.tail(5)).toMatch(/WARN provider failed with key sk-…\[redacted\]/);
  });

  it('keeps a crash marker for one launch and builds a redacted issue link', () => {
    const log = startLogging(mkdtempSync(join(tmpdir(), 'z0-log-')));
    expect(log.takeCrash()).toBeNull();
    log.markCrash('TypeError: boom with sk-test-1234567890abcdef\n    at x.js:1');
    const crash = log.takeCrash()!;
    expect(crash).toMatch(/^TypeError: boom with sk-…\[redacted\]/);
    expect(log.takeCrash()).toBeNull();
    const url = new URL(crashIssueUrl('0.1.30', 'win32', crash));
    expect(url.searchParams.get('title')).toBe('Crash: TypeError: boom with sk-…[redacted]');
    expect(url.searchParams.get('body')).toContain('zer0bot 0.1.30 on win32');
    expect(url.searchParams.get('body')).not.toContain('1234567890abcdef');
  });
});
