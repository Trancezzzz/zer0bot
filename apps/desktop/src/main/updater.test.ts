import { describe, expect, it } from 'vitest';
import { plainNotes } from './updater';

describe('update release notes', () => {
  it('turns GitHub HTML into readable text', () => {
    expect(plainNotes('<h2>New</h2><ul><li>Deep research</li><li>Private &amp; safe</li></ul>')).toBe('New\n- Deep research\n- Private & safe');
    expect(plainNotes('<ul><li><strong>Faster</strong> search</li></ul>')).toBe('- **Faster** search');
    expect(plainNotes([{ note: '<p>One</p>' }, { note: null }])).toBe('One');
    expect(plainNotes(null)).toBeNull();
  });
});
