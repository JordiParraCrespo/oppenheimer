import type { BotTurnEntity } from '@oppenheimer/frontend-consumer';
import type { BotJobEvent, BotMessageEvent } from '@oppenheimer/shared/schemas/bot';
import { describe, expect, it } from 'vitest';
import {
  nowOf,
  summaryOf,
  wakeActivityOf,
} from '../screens/bot-chat/bot-chat-pane/bot-activity-panel/lib/wake-activity';
import {
  botMessage,
  botTurn,
  checkBackEvent,
  botConversation as conversation,
  dreamEvent,
  pullRequestEvent,
  sessionEvent,
} from './bot-entities.spec-support';

/**
 * What the activity panel says came of each wake. What breaks this: a wake
 * the bot answered reading as "Nothing new", a quiet one reading as "Told
 * you", or one still queued behind the owner's conversation not counted as
 * waiting (product/design/bots/quiet-wakes.md §5).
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
    expect(nowOf(wakeActivityOf(chat))).toEqual({ waiting: 1, working: false });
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

describe('summaryOf', () => {
  it('sums the last day by kind and leaves older wakes out', () => {
    const chat = conversation(
      [
        event('e1', 't1', pullRequestEvent({ event: 'pr_merged' })),
        event('e2', 't2', sessionEvent({ state: 'requires_action' })),
        event('e3', 't3', sessionEvent({ state: 'completed' }), minutesAgo(25 * 60)),
      ],
      [turn('t1', 'completed'), turn('t2', 'completed'), turn('t3', 'completed')],
    );
    expect(summaryOf(wakeActivityOf(chat), NOW)).toMatchObject({
      merged: 1,
      sessionsNeedInput: 1,
      sessionsDone: 0,
    });
  });
});

describe('a job that ended', () => {
  // What breaks this: a job's end summed as "1 other update", so a failed
  // job reads the same as a quiet one.
  it('counts as a job finished, or failed when it did not succeed', () => {
    const job: Omit<BotJobEvent, 'jobId' | 'state'> = {
      kind: 'job',
      name: 'export',
      command: 'make',
      exitCode: 1,
      durationMs: 1000,
      published: [],
    };
    const chat = conversation(
      [
        event('e1', 't1', { ...job, jobId: 'j000000000001', state: 'succeeded', exitCode: 0 }),
        event('e2', 't2', { ...job, jobId: 'j000000000002', state: 'failed' }),
        event('e3', 't3', { ...job, jobId: 'j000000000003', state: 'lost', exitCode: null }),
      ],
      [turn('t1', 'completed'), turn('t2', 'completed'), turn('t3', 'completed')],
    );
    expect(summaryOf(wakeActivityOf(chat), NOW)).toMatchObject({
      jobsDone: 1,
      jobsFailed: 2,
      other: 0,
    });
  });
});

describe('a session that asked for input', () => {
  it('is not counted as needing you once its turn was stopped', () => {
    const chat = conversation(
      [event('e1', 't1', sessionEvent({ state: 'requires_action' }))],
      [turn('t1', 'cancelled')],
    );
    expect(summaryOf(wakeActivityOf(chat), NOW).sessionsNeedInput).toBe(0);
  });
});

describe('a session that asked for input and then finished', () => {
  // What breaks this: "1 session needs input" standing all day after that
  // session's task finished, because its earlier ask was still counted.
  it('counts once, as done', () => {
    const at = (minutes: number) => minutesAgo(minutes);
    const chat = conversation(
      [
        event('e1', 't1', sessionEvent({ sessionId: 's1', state: 'requires_action' }), at(30)),
        event('e2', 't2', sessionEvent({ sessionId: 's1', state: 'completed' }), at(10)),
      ],
      [turn('t1', 'completed'), turn('t2', 'completed')],
    );
    expect(summaryOf(wakeActivityOf(chat), NOW)).toMatchObject({
      sessionsNeedInput: 0,
      sessionsDone: 1,
    });
  });
});
