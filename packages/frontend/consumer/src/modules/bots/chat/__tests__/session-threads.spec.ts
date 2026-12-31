import { describe, expect, it } from 'vitest';
import { botMessage, botStep, sessionEvent } from '../../../../testing';
import type { BotMessageEntity } from '../../bot-conversation.entity';
import type { ChatTurnBlock } from '../chat-turns';
import { sessionThreads } from '../session-threads';

/**
 * Which session stands over which of the bot's words. What breaks this: the
 * bot reporting on a session with nothing saying which, only the first of two
 * exchanges in a turn named, or the way to a session it wrote to lost when it
 * said nothing after.
 */

const said = (id: string, content = 'On it.') =>
  botMessage({ id, turnId: 't1', role: 'assistant', content });
const reached = (id: string, ...sessionIds: (string | null)[]) =>
  botMessage({
    id,
    turnId: 't1',
    role: 'activity',
    steps: sessionIds.map((sessionId, at) => botStep({ callId: `${id}-${at}`, sessionId })),
  });
const woke = (sessionId: string, sessionName: string) =>
  botMessage({
    id: `w-${sessionName}`,
    turnId: 't1',
    role: 'event',
    event: sessionEvent({ sessionId, sessionName }),
  });

function threadsOf(
  { asked = [], answer = [], about }: Partial<Pick<ChatTurnBlock, 'asked' | 'answer' | 'about'>>,
  writing = false,
) {
  const { over, after } = sessionThreads(
    { key: 't1', turnId: 't1', turn: undefined, asked, answer, about },
    writing,
  );
  return {
    over: Object.fromEntries([...over].map(([id, thread]) => [id, thread.sessions])),
    after: after === null ? [] : after.sessions,
  };
}

describe('sessionThreads', () => {
  it('names a session over the first words after each exchange with it, and over no others', () => {
    const answer: BotMessageEntity[] = [
      said('m1'),
      reached('a1', 's-1', 's-1', null),
      said('m2'),
      said('m3'),
      reached('a2', 's-1', 's-2'),
      said('m4'),
    ];
    expect(threadsOf({ answer })).toEqual({
      over: {
        m2: [{ sessionId: 's-1' }],
        m4: [{ sessionId: 's-1' }, { sessionId: 's-2' }],
      },
      after: [],
    });
  });

  it('names a session that woke the bot by the name it had, once, though the bot then writes to it', () => {
    const asked = [woke('s-1', 'Old name'), woke('s-1', 'Invoices')];
    const answer = [reached('a1', 's-1'), said('m1')];
    const named = { over: { m1: [{ sessionId: 's-1', name: 'Invoices' }] }, after: [] };
    expect(threadsOf({ asked, answer })).toEqual(named);
    // The quiet chat takes the wake's line out and hands on which sessions it named.
    expect(threadsOf({ about: [{ sessionId: 's-1', name: 'Invoices' }], answer })).toEqual(named);
  });

  it('keeps a session the bot reached at the end when it says nothing after, and drops one that only woke it', () => {
    const asked = [woke('s-1', 'Invoices')];
    expect(threadsOf({ asked, answer: [reached('a1', 's-2'), said('m1', ' ')] })).toEqual({
      over: {},
      after: [{ sessionId: 's-2' }],
    });
  });

  // What breaks this: a session the bot answered taken for one that only woke it.
  it('keeps a session that woke the bot at the end when the bot then wrote to it', () => {
    expect(
      threadsOf({ asked: [woke('s-1', 'Invoices')], answer: [reached('a1', 's-1')] }).after,
    ).toEqual([{ sessionId: 's-1', name: 'Invoices' }]);
  });

  it('leaves no line at the end when every session was named', () => {
    const block = { key: 't1', turnId: 't1', turn: undefined, asked: [], answer: [said('m1')] };
    expect(sessionThreads(block, true).after).toBeNull();
  });

  it('leaves a message you steered in without the line, for the words the bot says next', () => {
    const steered = botMessage({ id: 'u1', turnId: 't1', role: 'user', content: 'Skip the docs' });
    expect(threadsOf({ answer: [reached('a1', 's-1'), steered, said('m1')] }).over).toEqual({
      m1: [{ sessionId: 's-1' }],
    });
  });

  // What breaks this: a line opened or focused while the words streamed, folded
  // shut and unfocused as they are stored.
  it('keeps a line its key when the words streaming under it are stored', () => {
    const block = { key: 't1', turnId: 't1', turn: undefined, asked: [] };
    const answer = [reached('a1', 's-1'), said('m1'), reached('a2', 's-2')];
    const streaming = sessionThreads({ ...block, answer }, true).after;
    const stored = sessionThreads({ ...block, answer: [...answer, said('m2')] }, false).over;
    expect(streaming?.key).toBe(stored.get('m2')?.key);
    expect(streaming?.key).not.toBe(stored.get('m1')?.key);
  });

  it('names both over the words streaming in', () => {
    const asked = [woke('s-1', 'Invoices')];
    expect(threadsOf({ asked, answer: [reached('a1', 's-2')] }, true).after).toEqual([
      { sessionId: 's-1', name: 'Invoices' },
      { sessionId: 's-2' },
    ]);
  });

  it('names the session an approved call reached over the turn that reports it', () => {
    const approved = (sessionId: string | null) =>
      botMessage({
        id: 'e1',
        turnId: 't1',
        role: 'event',
        event: {
          kind: 'approval',
          outcome: 'approved',
          tool: 'send_to_session',
          summary: 'Send it',
          sessionId,
        },
      });
    expect(threadsOf({ asked: [approved('s-1')], answer: [said('m1')] }).over).toEqual({
      m1: [{ sessionId: 's-1' }],
    });
    expect(threadsOf({ asked: [approved(null)], answer: [said('m1')] }).over).toEqual({});
    expect(threadsOf({ asked: [approved('s-1')] }).after).toEqual([{ sessionId: 's-1' }]);
  });
});
