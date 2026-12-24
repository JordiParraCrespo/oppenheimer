import type {
  BotConversationEntity,
  BotMessageEntity,
  BotTurnEntity,
} from '@oppenheimer/frontend-consumer';
import { describe, expect, it } from 'vitest';
import {
  nowOf,
  summaryOf,
  wakeActivityOf,
} from '../screens/bot-chat/bot-chat-pane/bot-activity-panel/lib/wake-activity';

/**
 * What the activity panel says came of each wake. What breaks this: a wake
 * the bot answered reading as "Nothing new", a quiet one reading as "Told
 * you", or one still queued behind the owner's conversation not counted as
 * waiting (product/design/bots/quiet-wakes.md §5).
 */
const NOW = new Date('2026-11-30T12:00:00Z').getTime();
const minutesAgo = (minutes: number) => new Date(NOW - minutes * 60_000);
const event = (id: string, turnId: string, payload: Record<string, unknown>, at = minutesAgo(5)) =>
  ({
    id,
    turnId,
    role: 'event',
    content: '',
    event: payload,
    createdAt: at,
  }) as unknown as BotMessageEntity;
const reply = (id: string, turnId: string, content: string) =>
  ({
    id,
    turnId,
    role: 'assistant',
    content,
    createdAt: minutesAgo(4),
  }) as unknown as BotMessageEntity;
const turn = (id: string, status: BotTurnEntity['status']) => ({ id, status }) as BotTurnEntity;
const conversation = (messages: BotMessageEntity[], turns: BotTurnEntity[]) =>
  ({ messages, turns }) as unknown as BotConversationEntity;

describe('wakeActivityOf', () => {
  const chat = conversation(
    [
      event('e1', 't1', { kind: 'session', state: 'completed' }),
      reply('r1', 't1', 'AMM-04 finished.'),
      event('e2', 't2', { kind: 'check_back', about: 'the deploy' }),
      reply('r2', 't2', '   '),
      event('e3', 't3', { kind: 'pull_request', event: 'pr_merged' }),
      event('e4', 't4', { kind: 'session', state: 'failed' }),
      {
        id: 'u1',
        turnId: 't5',
        role: 'user',
        content: 'Hi',
        createdAt: minutesAgo(1),
      } as unknown as BotMessageEntity,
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
        {
          id: 'd1',
          turnId: null,
          role: 'event',
          content: '',
          event: { kind: 'dream', activity: 'dreamed' },
          createdAt: minutesAgo(5),
        } as unknown as BotMessageEntity,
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
        event('e1', 't1', { kind: 'pull_request', event: 'pr_merged' }),
        event('e2', 't2', { kind: 'session', state: 'requires_action' }),
        event('e3', 't3', { kind: 'session', state: 'completed' }, minutesAgo(25 * 60)),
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
    const job = {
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
      [event('e1', 't1', { kind: 'session', state: 'requires_action' })],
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
        event('e1', 't1', { kind: 'session', sessionId: 's1', state: 'requires_action' }, at(30)),
        event('e2', 't2', { kind: 'session', sessionId: 's1', state: 'completed' }, at(10)),
      ],
      [turn('t1', 'completed'), turn('t2', 'completed')],
    );
    expect(summaryOf(wakeActivityOf(chat), NOW)).toMatchObject({
      sessionsNeedInput: 0,
      sessionsDone: 1,
    });
  });
});
