import type { BotMessageEvent } from '@oppenheimer/shared/schemas/bot';
import { describe, expect, it } from 'vitest';
import {
  botMessage,
  botTurn,
  checkBackEvent,
  botConversation as conversation,
  dreamEvent,
  pullRequestEvent,
  sessionEvent,
} from '../../../../testing';
import type { BotTurnEntity } from '../../bot-conversation.entity';
import { wakeActivityOf, wakesNow } from '../wake-activity';

/**
 * What the activity panel says came of each wake. What breaks this: a wake
 * the bot answered reading as "Nothing new", a quiet one reading as "Told
 * you", or one still queued behind the owner's conversation not counted as
 * waiting.
 */
const NOW = new Date('2026-11-30T12:00:00Z').getTime();
const minutesAgo = (minutes: number) => new Date(NOW - minutes * 60_000);
const event = (id: string, turnId: string, payload: BotMessageEvent, at = minutesAgo(5)) =>
  botMessage({ id, turnId, role: 'event', event: payload, createdAt: at });
const reply = (id: string, turnId: string, content: string) =>
  botMessage({ id, turnId, role: 'assistant', content, createdAt: minutesAgo(4) });
const turn = (id: string, status: BotTurnEntity['status']) => botTurn({ id, status });

describe('wakeActivityOf', () => {
  const chat = conversation(
    [
      event('e1', 't1', sessionEvent({ state: 'completed' })),
      reply('r1', 't1', 'AMM-04 finished.'),
      event('e2', 't2', checkBackEvent({ about: 'the deploy' })),
      reply('r2', 't2', '   '),
      event('e3', 't3', pullRequestEvent({ event: 'pr_merged' })),
      event('e4', 't4', sessionEvent({ state: 'failed' })),
      botMessage({
        id: 'u1',
        turnId: 't5',
        role: 'user',
        content: 'Hi',
        createdAt: minutesAgo(1),
      }),
    ],
    [
      turn('t1', 'completed'),
      turn('t2', 'completed'),
      turn('t3', 'queued'),
      turn('t4', 'failed'),
      turn('t5', 'running'),
    ],
  );

  it('lists each wake newest first with what came of it, and none of your messages', () => {
    expect(wakeActivityOf(chat).map((item) => [item.message.id, item.outcome])).toEqual([
      ['e4', 'failed'],
      ['e3', 'waiting'],
      ['e2', 'quiet'],
      ['e1', 'told'],
    ]);
  });

  it('counts what waits behind your conversation', () => {
    expect(wakesNow(wakeActivityOf(chat))).toEqual({ waiting: 1, working: false });
  });
});

describe('a line outside any turn', () => {
  it('reads as noted, never as told you', () => {
    const chat = conversation(
      [
        botMessage({
          id: 'd1',
          turnId: null,
          role: 'event',
          event: dreamEvent(),
          createdAt: minutesAgo(5),
        }),
      ],
      [],
    );
    expect(wakeActivityOf(chat).map((item) => item.outcome)).toEqual(['noted']);
  });
});
