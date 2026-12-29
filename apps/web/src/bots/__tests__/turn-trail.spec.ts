import type {
  BotMessageEntity,
  BotTurnEntity,
  ChatTurnBlock,
} from '@oppenheimer/frontend-consumer';
import { botMessage, botTurn } from '@oppenheimer/frontend-consumer/testing';
import { describe, expect, it } from 'vitest';
import { compactTokens, turnTrail } from '../lib/turn-trail';

/** What a finished turn trails under it, in each of the chat's two views. */

const said = (id: string, role: BotMessageEntity['role'], content: string) =>
  botMessage({ id, turnId: 't', role, content });
const block = (
  status: BotTurnEntity['status'],
  answer: BotMessageEntity[] = [],
): ChatTurnBlock => ({
  key: 't',
  turnId: 't',
  turn: botTurn({ id: 't', status }),
  asked: [],
  answer,
});

describe('compactTokens', () => {
  it('prints thousands with one decimal under ten thousand, whole above', () => {
    expect(compactTokens(840)).toBe('840');
    expect(compactTokens(3100)).toBe('3.1k');
    expect(compactTokens(2000)).toBe('2k');
    expect(compactTokens(12_400)).toBe('12k');
  });
});

describe('turnTrail', () => {
  const replied = block('completed', [said('r', 'assistant', 'Done.')]);
  const ranTools = block('completed', [said('a', 'activity', '')]);

  /**
   * The two views' trails, decided once. What breaks this: the quiet chat
   * trailing time, model or tokens, its actions standing under every reply,
   * or a stopped turn losing its Stopped behind a hover.
   */
  it('trails everything, always, while the tool calls are shown', () => {
    expect(turnTrail(replied, 'completed', true, false)).toEqual({
      meta: 'full',
      actions: 'always',
    });
    expect(turnTrail(ranTools, 'completed', true, false)).toEqual({
      meta: 'full',
      actions: 'always',
    });
  });

  it('trails a reply with its actions on hover and no words while they are hidden', () => {
    expect(turnTrail(replied, 'completed', false, false)).toEqual({
      meta: 'none',
      actions: 'onHover',
    });
  });

  it('keeps Stopped standing, with its actions, on a stopped turn', () => {
    expect(turnTrail(block('cancelled'), 'cancelled', false, true)).toEqual({
      meta: 'stopped',
      actions: 'always',
    });
  });

  it('trails a turn that only ran tools only when it is the newest, for its Retry', () => {
    expect(turnTrail(ranTools, 'completed', false, false)).toBeNull();
    expect(turnTrail(ranTools, 'completed', false, true)).toEqual({
      meta: 'none',
      actions: 'onHover',
    });
  });
});
