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
   * keeping a line under every reply, a stopped turn losing its Stopped, or
   * Retry offered twice, on an older turn or nowhere.
   */
  it('trails the full line, Retry on it, while the tool calls are shown', () => {
    expect(turnTrail(replied, 'completed', true, true)).toEqual({ line: 'full', retryOn: null });
    expect(turnTrail(ranTools, 'completed', true, false)).toEqual({ line: 'full', retryOn: null });
  });

  it('trails nothing under a reply while they are hidden, its Retry with the last words', () => {
    const inTwoParts = block('completed', [
      said('first', 'assistant', 'On it.'),
      said('last', 'assistant', 'Done.'),
      said('work', 'activity', ''),
    ]);
    expect(turnTrail(inTwoParts, 'completed', false, true)).toEqual({
      line: null,
      retryOn: 'last',
    });
    expect(turnTrail(inTwoParts, 'completed', false, false)).toEqual({ line: null, retryOn: null });
  });

  it('keeps Stopped on a stopped turn, with its Retry', () => {
    const stopped = block('cancelled', [said('r', 'assistant', 'I was')]);
    expect(turnTrail(stopped, 'cancelled', false, true)).toEqual({
      line: 'stopped',
      retryOn: null,
    });
  });

  it('leaves a failed turn to its failure, which offers Retry itself', () => {
    const failed = block('failed', [said('r', 'assistant', 'I was')]);
    expect(turnTrail(failed, 'failed', false, true)).toEqual({ line: null, retryOn: null });
  });

  it('trails a turn that only ran tools only when it is the newest, for its Retry', () => {
    expect(turnTrail(ranTools, 'completed', false, false)).toEqual({ line: null, retryOn: null });
    expect(turnTrail(ranTools, 'completed', false, true)).toEqual({ line: 'retry', retryOn: null });
  });
});
