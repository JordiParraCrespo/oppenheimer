/**
 * Where a turn runs: the owner's turns of a host bot in its home, anyone
 * else's on the host as a guest, outside the home. The resolver's spec covers
 * what a host turn then carries.
 */
import { turnPlace } from '../domain/bot-turn-runtime.policy';

describe('turnPlace', () => {
  it('sends the owner’s turn on Anthropic or GLM to the home', () => {
    expect(turnPlace('host', 'anthropic', { contact: null })).toBe('home');
    expect(turnPlace('host', 'glm', { contact: null })).toBe('home');
  });

  it('sends a contact’s or a group’s turn to the host as a guest, never into the home', () => {
    expect(turnPlace('host', 'anthropic', { contact: 'direct' })).toBe('guest');
    expect(turnPlace('host', 'glm', { contact: 'group' })).toBe('guest');
  });

  it('keeps in Oppenheimer a host bot on a provider Claude Code cannot speak, instead of failing every turn', () => {
    expect(turnPlace('host', 'openai', { contact: null })).toBe('api');
    expect(turnPlace('host', 'openai', { contact: 'direct' })).toBe('api');
  });

  it('keeps an Oppenheimer bot’s turns in Oppenheimer, whoever they answer', () => {
    expect(turnPlace('oppenheimer', 'anthropic', { contact: null })).toBe('api');
    expect(turnPlace('oppenheimer', 'anthropic', { contact: 'group' })).toBe('api');
  });
});
