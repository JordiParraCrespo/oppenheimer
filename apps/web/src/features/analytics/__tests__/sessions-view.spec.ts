import { describe, expect, it } from 'vitest';
import { agentLabelOf, formatWait } from '../lib/sessions-view';

/**
 * How the Sessions tab writes an answer time and an agent. Regression: a
 * 40-second answer drawn as "0m", or an agent a newer API names breaking
 * the row instead of showing its id.
 */
describe('the Sessions tab’s words', () => {
  it('writes an answer under a minute in seconds, and longer ones in hours and minutes', () => {
    expect(formatWait(40, 'en')).toBe('40s');
    expect(formatWait(3900, 'en')).toBe('1h 05m');
  });

  it('names a known agent by its label and an unknown one by its id', () => {
    expect(agentLabelOf('claude-code')).toBe('Claude Code');
    expect(agentLabelOf('cursor')).toBe('Cursor');
    expect(agentLabelOf('someday-agent')).toBe('someday-agent');
  });
});
