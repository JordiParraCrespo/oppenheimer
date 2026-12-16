/**
 * Which turns go to the bot's host: the owner's, on a provider Claude Code
 * speaks. The resolver's spec covers what a host turn then carries.
 */
import { turnRunsOnHost } from '../domain/bot-turn-runtime.policy';

describe('turnRunsOnHost', () => {
  it('sends the owner’s turn on Anthropic or GLM to the host', () => {
    expect(turnRunsOnHost('host', 'anthropic', { contact: null })).toBe(true);
    expect(turnRunsOnHost('host', 'glm', { contact: null })).toBe(true);
  });

  it('keeps in Oppenheimer a host bot on a provider Claude Code cannot speak, instead of failing every turn', () => {
    expect(turnRunsOnHost('host', 'openai', { contact: null })).toBe(false);
  });

  it('keeps a contact’s turn and an Oppenheimer bot’s turn in Oppenheimer', () => {
    expect(turnRunsOnHost('host', 'anthropic', { contact: { id: 'c-1' } as never })).toBe(false);
    expect(turnRunsOnHost('oppenheimer', 'anthropic', { contact: null })).toBe(false);
  });
});
