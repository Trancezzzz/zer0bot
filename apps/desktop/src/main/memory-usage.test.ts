import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createAttachmentStore } from './attachments';
import { createBotService } from './bot-service';
import { openDatabase } from './db';
import { usage } from './db/schema';
import { budgetAlert, createMemory, usageSummary } from './memory-usage';
import { createProviderService } from './providers-service';
import { createSecretStore } from './secrets';

const db = () => openDatabase(':memory:', join(import.meta.dirname, '../../drizzle'));

describe('memory', () => {
  it('turns "remember that…" into a proposal and builds a capped prompt block', () => {
    const m = createMemory(db());
    expect(m.proposalFrom('Remember that I prefer Python.')).toBe('I prefer Python');
    expect(m.proposalFrom('please remember my dog is called Rex')).toBe('My dog is called Rex');
    expect(m.proposalFrom('What do you remember?')).toBeNull();
    expect(m.block()).toBeNull();
    const { id } = m.add('I prefer Python');
    m.add('I live in Lisbon');
    expect(m.block()).toMatch(/remember.*\n- I live in Lisbon\n- I prefer Python|remember.*\n- I prefer Python\n- I live in Lisbon/s);
    for (let i = 0; i < 100; i++) m.add(`fact number ${i} `.repeat(5));
    expect(m.block()!.length).toBeLessThanOrEqual(2000);
    m.update(id, 'I prefer TypeScript');
    expect(m.list().some((x) => x.content === 'I prefer TypeScript')).toBe(true);
    m.clear();
    expect(m.list()).toEqual([]);
  });

  it('the remember tool saves a fact (and is approval-gated)', async () => {
    const m = createMemory(db());
    const tool = m.tool();
    expect(tool.risk).toBe('execute');
    await tool.run({ fact: 'Likes tea' }, { signal: new AbortController().signal });
    expect(m.list().map((x) => x.content)).toEqual(['Likes tea']);
  });
});

describe('usage summary', () => {
  it('totals the current month by provider, model and chat', () => {
    const d = db();
    const secrets = createSecretStore(d, { isAvailable: () => true, encrypt: (s) => Buffer.from(s), decrypt: (b) => b.toString() });
    const bots = createBotService(d, createProviderService(d, secrets), createAttachmentStore(mkdtempSync(join(tmpdir(), 'zer0bot-att-'))));
    bots.create({ name: 'Coder', color: '#7C6CF2', systemPrompt: 'You are Coder.' });
    const { conversationId } = bots.open(bots.list()[0]!.id);
    const row = (providerId: string, modelId: string, costUsd: number | null, at = new Date()) =>
      d.insert(usage).values({ conversationId, providerId, modelId, inputTokens: 100, outputTokens: 50, costUsd, createdAt: at }).run();
    row('openai', 'gpt-5', 0.02);
    row('openai', 'gpt-5', 0.01);
    row('anthropic', 'claude-opus-5-5', 0.05);
    row('ollama', 'llama3', null);
    row('openai', 'gpt-5', 9, new Date(2020, 0, 15)); // an old month: not in this month's totals
    const s = usageSummary(d, 1);
    expect(s.month.costUsd).toBeCloseTo(0.08);
    expect(s.month.messages).toBe(4);
    expect(s.byProvider[0]).toMatchObject({ providerId: 'anthropic', costUsd: 0.05 });
    expect(s.byModel.find((m) => m.model === 'openai/gpt-5')).toMatchObject({ messages: 2, tokens: 300 });
    expect(s.byChat[0]).toMatchObject({ conversationId, costUsd: expect.closeTo(0.08) });
    expect(s.months.map((m) => m.key)).toContain('2020-01');
    expect(s.budget).toBe(1);
  });
});

describe('budgetAlert', () => {
  it('warns once at 80% and once at 100% each month', () => {
    expect(budgetAlert(5, null, '2026-12', null)).toBeNull();
    expect(budgetAlert(7, 10, '2026-12', null)).toBeNull();
    expect(budgetAlert(8.5, 10, '2026-12', null)).toEqual({ key: '2026-12:80', text: "You've spent $8.50 this month, 85% of your $10.00 budget." });
    expect(budgetAlert(9, 10, '2026-12', '2026-12:80')).toBeNull();
    expect(budgetAlert(10.2, 10, '2026-12', '2026-12:80')?.key).toBe('2026-12:100');
    expect(budgetAlert(11, 10, '2026-12', '2026-12:100')).toBeNull();
    expect(budgetAlert(9, 10, '2027-01', '2026-12:100')?.key).toBe('2027-01:80');
  });
});
