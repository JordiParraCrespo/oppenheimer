/**
 * Where a turn runs: the owner's turns of a host bot in its home, anyone
 * else's on the host as a guest, outside the home. The resolver's spec covers
 * what a host turn then carries.
 */
import { turnPlace } from '../domain/turns/bot-turn-runtime.policy';

describe('turnPlace', () => {
  it('sends the owner’s turn on Anthropic or GLM to the home', () => {
    expect(turnPlace('host', 'anthropic', { contact: null }, 0)).toBe('home');
    expect(turnPlace('host', 'glm', { contact: null }, 0)).toBe('home');
  });

  it('sends a contact’s or a group’s turn to the host as a guest, never into the home', () => {
    expect(turnPlace('host', 'anthropic', { contact: 'direct' }, 0)).toBe('guest');
    expect(turnPlace('host', 'glm', { contact: 'group' }, 0)).toBe('guest');
  });

  // What breaks this: a contact's photo dropped on its way to the host, which
  // passes no images yet, where the API read it to them before guests ran there.
  it('keeps a contact’s turn that carries images in Oppenheimer, which can read them to the model', () => {
    expect(turnPlace('host', 'anthropic', { contact: 'direct' }, 1)).toBe('api');
    expect(turnPlace('host', 'glm', { contact: 'group' }, 2)).toBe('api');
  });

  it('keeps in Oppenheimer a host bot on a provider Claude Code cannot speak, instead of failing every turn', () => {
    expect(turnPlace('host', 'openai', { contact: null }, 0)).toBe('api');
    expect(turnPlace('host', 'openai', { contact: 'direct' }, 0)).toBe('api');
  });

  it('keeps an Oppenheimer bot’s turns in Oppenheimer, whoever they answer', () => {
    expect(turnPlace('oppenheimer', 'anthropic', { contact: null }, 0)).toBe('api');
    expect(turnPlace('oppenheimer', 'anthropic', { contact: 'group' }, 0)).toBe('api');
  });
});
