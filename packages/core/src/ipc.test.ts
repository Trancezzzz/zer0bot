import { describe, expect, it } from 'vitest';
import { ipcContract, maskSecret } from './ipc';

describe('maskSecret', () => {
  it('keeps the vendor prefix and last 4', () => {
    expect(maskSecret('sk-abcdefghijklmnop1234')).toBe('sk-…1234');
    expect(maskSecret('AIzaSyABCDEFGHIJ9876')).toBe('…9876');
  });
  it('fully hides short secrets', () => {
    expect(maskSecret('short')).toBe('••••');
  });
});

describe('ipcContract', () => {
  it('rejects malformed input', () => {
    expect(ipcContract['secrets:set'].input.safeParse({ providerId: '', secret: 'x' }).success).toBe(false);
    expect(ipcContract['secrets:set'].input.safeParse({ providerId: 'openai', secret: 'x' }).success).toBe(true);
  });
});

import { fillPrompt, promptVariables } from './bots';

describe('prompt variables', () => {
  it('finds unique variables in order and fills them', () => {
    const body = 'Summarise {{text}} for {{ audience }} in {{length}} points. Again: {{text}}';
    expect(promptVariables(body)).toEqual(['text', 'audience', 'length']);
    expect(fillPrompt(body, { text: 'X', audience: 'kids', length: '3' })).toBe('Summarise X for kids in 3 points. Again: X');
  });
});
