import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { redact, startLogging } from './logs';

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
});
