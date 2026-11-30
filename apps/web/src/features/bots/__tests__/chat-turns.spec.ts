import type {
  BotConversationEntity,
  BotMessageEntity,
  BotToolStep,
  BotTurnEntity,
} from '@oppenheimer/frontend-consumer';
import type { BotSubagentProgress } from '@oppenheimer/shared/schemas/bot';
import { describe, expect, it } from 'vitest';
import {
  type ChatTurnBlock,
  chatTurns,
  compactTokens,
  greets,
  isQuietRoutineRun,
  liveLineFor,
  markersBefore,
  newestSentId,
  replyText,
  retryContent,
  turnDurationMs,
  turnPhase,
  turnTrail,
  visibleTurns,
} from '../lib/chat-turns';

/** How the chat reads the stored conversation: as turns, each your message and the bot's work. */

const message = (id: string, turnId: string | null, role: BotMessageEntity['role']) =>
  ({ id, turnId, role }) as BotMessageEntity;
const turn = (id: string) => ({ id }) as BotTurnEntity;
const conversation = (
  messages: BotMessageEntity[],
  turns: BotTurnEntity[],
  waiting: string[] = [],
) =>
  ({
    messages,
    turns,
    waitingMessages: waiting.map((turnId) => ({ turnId, text: '', images: 0 })),
    turn: (id: string) => turns.find((row) => row.id === id),
  }) as unknown as BotConversationEntity;

describe('chatTurns', () => {
  // What breaks this: a turn that compacted drawing a line for it, above the
  // bot's work as if it opened the turn, and Retry resending its note as yours.
  it('leaves a compaction out of the chat, and Retry on your message', () => {
    const folded = {
      id: 'm3',
      turnId: 't1',
      role: 'event',
      content: 'Earlier in this turn, what you had read was summarized.',
      attachments: [],
      event: { kind: 'compaction', tokensBefore: 91_000, tokensAfter: 18_000 },
    } as unknown as BotMessageEntity;
    const asked = { ...message('m1', 't1', 'user'), content: 'Tag the invoices', attachments: [] };
    const ended = { id: 't1', status: 'completed', isActive: false } as BotTurnEntity;
    const blocks = chatTurns(
      conversation(
        [
          asked as unknown as BotMessageEntity,
          message('m2', 't1', 'activity'),
          folded,
          message('m4', 't1', 'activity'),
        ],
        [ended],
      ),
    );
    expect(
      blocks.map((block) => [block.asked.map((row) => row.id), block.answer.map((row) => row.id)]),
    ).toEqual([[['m1'], ['m2', 'm4']]]);
    expect(retryContent(blocks)).toBe('Tag the invoices');
  });

  // What breaks this: a routine's run opening its turn with a line that names
  // the routine, so the bot's message reads as an automation's output; or a
  // run that did not happen, which the owner must hear of, dropped with it.
  it('leaves a routine’s run and its changes out of the chat, and keeps what needs the owner', () => {
    const routine = (id: string, turnId: string | null, activity: string, reason: string | null) =>
      ({
        ...message(id, turnId, 'event'),
        event: { kind: 'routine', activity, automationId: 'a-1', runId: null, name: 'PRs', reason },
      }) as unknown as BotMessageEntity;
    const blocks = chatTurns(
      conversation(
        [
          routine('r1', 't1', 'ran', null),
          message('m1', 't1', 'assistant'),
          routine('r2', null, 'saved', null),
          routine('r3', null, 'paused', 'user'),
          routine('r4', null, 'paused', 'bot_provider_missing'),
          routine('r5', null, 'failed', 'missed'),
        ],
        [turn('t1')],
      ),
    );
    expect(
      blocks.map((block) => [block.asked.map((row) => row.id), block.answer.map((row) => row.id)]),
    ).toEqual([
      [[], ['m1']],
      [['r4'], []],
      [['r5'], []],
    ]);
  });

  // What breaks this: a routine's turn that failed before the bot wrote, or a
  // heartbeat that found nothing, losing its place with its line: the first
  // drawn under everything said since, the second as an empty gap every hour.
  it('keeps a routine’s turn where it ran, and leaves out one that only ran tools', () => {
    const ran = {
      ...message('r1', 't1', 'event'),
      event: { kind: 'routine', activity: 'ran', automationId: 'a-1', runId: 'r', name: 'PRs' },
    } as unknown as BotMessageEntity;
    const failed = { id: 't1', status: 'failed' } as BotTurnEntity;
    const quiet = { id: 't3', status: 'completed' } as BotTurnEntity;
    const blocks = chatTurns(
      conversation(
        [
          ran,
          message('m1', 't2', 'user'),
          message('m2', 't2', 'assistant'),
          { ...ran, id: 'r2', turnId: 't3' } as BotMessageEntity,
          { ...message('m3', 't3', 'activity'), steps: [] } as unknown as BotMessageEntity,
        ],
        [failed, turn('t2'), quiet],
      ),
    );
    expect(blocks.map((block) => block.turnId)).toEqual(['t1', 't2', 't3']);
    expect(blocks.map((block) => isQuietRoutineRun(block, false))).toEqual([false, false, true]);
    expect(blocks.map((block) => isQuietRoutineRun(block, true))).toEqual([false, false, false]);
  });

  it('groups each turn’s messages under it, your message apart from the bot’s work', () => {
    const blocks = chatTurns(
      conversation(
        [
          message('m1', 't1', 'user'),
          message('m2', 't1', 'activity'),
          message('m3', 't1', 'assistant'),
          message('m4', 't2', 'user'),
        ],
        [turn('t1'), turn('t2')],
      ),
    );
    expect(
      blocks.map((block) => [
        block.turnId,
        block.asked.map((row) => row.id),
        block.answer.map((row) => row.id),
      ]),
    ).toEqual([
      ['t1', ['m1'], ['m2', 'm3']],
      ['t2', ['m4'], []],
    ]);
  });

  // What breaks this: a message steered into a turn drawn as the turn's
  // opening, above work the bot did before it took it.
  it('keeps a message you steered in inside the answer, where the bot took it', () => {
    const blocks = chatTurns(
      conversation(
        [
          message('m1', 't1', 'user'),
          message('m2', 't1', 'activity'),
          message('s1', 't1', 'user'),
          message('m3', 't1', 'activity'),
        ],
        [turn('t1')],
      ),
    );
    expect(
      blocks.map((block) => [block.asked.map((row) => row.id), block.answer.map((row) => row.id)]),
    ).toEqual([[['m1'], ['m2', 's1', 'm3']]]);
  });

  // What breaks this: a message sent while the bot works drawn twice, in the
  // transcript as a queued turn and on the composer as waiting.
  it('leaves out a message waiting behind the turn under way, which the composer shows', () => {
    const blocks = chatTurns(
      conversation(
        [message('m1', 't1', 'user'), message('m2', 't1', 'activity'), message('m3', 't2', 'user')],
        [turn('t1'), turn('t2')],
        ['t2'],
      ),
    );
    expect(blocks.map((block) => block.turnId)).toEqual(['t1']);
  });

  // What breaks this: a routine's line outside any turn folded into the turn
  // beside it, or dropped, or two such lines merged into one.
  it('draws each line outside any turn as a block of its own, where it happened', () => {
    const blocks = chatTurns(
      conversation(
        [
          message('m1', 't1', 'user'),
          message('r1', null, 'event'),
          message('r2', null, 'event'),
          message('m2', 't1', 'assistant'),
        ],
        [turn('t1')],
      ),
    );
    expect(
      blocks.map((block) => [block.key, block.turnId, block.asked.map((row) => row.id)]),
    ).toEqual([
      ['t1', 't1', ['m1']],
      ['r1', null, ['r1']],
      ['r2', null, ['r2']],
    ]);
  });

  /** A turn older than the page has its messages and no row: drawn without a header, not dropped. */
  it('keeps messages whose turn the page does not hold', () => {
    const [block] = chatTurns(conversation([message('m1', 'old', 'assistant')], []));
    expect(block?.turn).toBeUndefined();
    expect(block?.answer).toHaveLength(1);
  });
});

describe('newestSentId', () => {
  // What breaks this: a page of older history laid above a window that holds
  // none of your messages counts your last message there as just sent, so the
  // chat glides it to the top and pins to the end while you scroll up.
  it('is your newest message in the live window, never one in an older page', () => {
    const blocks = chatTurns(
      conversation(
        [
          message('m1', 't1', 'user'),
          message('m2', 't1', 'assistant'),
          message('m3', 't2', 'activity'),
        ],
        [turn('t1'), turn('t2')],
      ),
    );
    expect(newestSentId(blocks)).toBe('m1');
    expect(newestSentId(blocks, new Set(['m1', 'm2']))).toBeUndefined();
  });
});

describe('turnDurationMs', () => {
  it('is how long the turn ran, and nothing for one that never started', () => {
    const ran = {
      startedAt: new Date('2026-10-15T09:00:00Z'),
      endedAt: new Date('2026-10-15T09:00:12Z'),
    } as BotTurnEntity;
    expect(turnDurationMs(ran)).toBe(12_000);
    expect(turnDurationMs({ startedAt: null, endedAt: new Date() } as BotTurnEntity)).toBeNull();
  });
});

describe('turnPhase', () => {
  const at = (status: BotTurnEntity['status']) => ({ status }) as BotTurnEntity;

  /** Thinking until the first word or call shows, then working; an ended turn says how it ended. */
  it('tells thinking from working by whether anything is on screen yet', () => {
    expect(turnPhase(at('queued'), false)).toBe('queued');
    expect(turnPhase(at('running'), false)).toBe('thinking');
    expect(turnPhase(at('running'), true)).toBe('working');
    expect(turnPhase(at('cancelled'), true)).toBe('cancelled');
    expect(turnPhase(at('failed'), false)).toBe('failed');
  });
});

const said = (
  id: string,
  role: BotMessageEntity['role'],
  content: string,
  attachments: BotMessageEntity['attachments'] = [],
) => ({ id, turnId: 't', role, content, attachments }) as BotMessageEntity;
const block = (
  status: BotTurnEntity['status'] | undefined,
  asked: BotMessageEntity[],
  answer: BotMessageEntity[] = [],
): ChatTurnBlock => ({
  key: 't',
  turnId: 't',
  turn: status
    ? ({ id: 't', status, isActive: status === 'queued' || status === 'running' } as BotTurnEntity)
    : undefined,
  asked,
  answer,
});

describe('replyText', () => {
  it('copies what the bot said, a blank line apart, and none of its tool work', () => {
    const turnBlock = block(
      'completed',
      [],
      [
        said('a', 'assistant', ' First. '),
        said('b', 'activity', ''),
        said('c', 'assistant', 'Second.'),
      ],
    );
    expect(replyText(turnBlock)).toBe('First.\n\nSecond.');
  });
});

describe('retryContent', () => {
  /** Retry resends the question of the newest turn once it has ended, and only that one. */
  it('is your last message in the newest ended turn, and nothing while it runs', () => {
    const asked = [said('q1', 'user', 'first try'), said('q2', 'user', 'what about bun?')];
    expect(retryContent([block('failed', asked)])).toBe('what about bun?');
    expect(
      retryContent([block('completed', [said('q0', 'user', 'old')]), block('cancelled', asked)]),
    ).toBe('what about bun?');
    expect(retryContent([block('failed', asked), block('running', asked)])).toBeNull();
    expect(retryContent([block(undefined, asked)])).toBeNull();
    expect(retryContent([])).toBeNull();
    // A routine's line after the turn does not take Retry away.
    const line: ChatTurnBlock = { key: 'r1', turnId: null, turn: undefined, asked: [], answer: [] };
    expect(retryContent([block('failed', asked), line])).toBe('what about bun?');
  });

  it('offers no Retry for a message that carried images: an image is sent once', () => {
    const image = { id: 'a1', mimeType: 'image/png' as const, sizeBytes: 10, name: 'shot.png' };
    expect(retryContent([block('failed', [said('q1', 'user', 'what is this?', [image])])])).toBe(
      null,
    );
    expect(retryContent([block('failed', [said('q1', 'user', '', [image])])])).toBeNull();
  });
});

describe('compactTokens', () => {
  it('prints thousands with one decimal under ten thousand, whole above', () => {
    expect(compactTokens(840)).toBe('840');
    expect(compactTokens(3100)).toBe('3.1k');
    expect(compactTokens(2000)).toBe('2k');
    expect(compactTokens(12_400)).toBe('12k');
  });
});

describe('markersBefore', () => {
  const at = (iso: string, model: string): ChatTurnBlock => ({
    key: iso,
    turnId: iso,
    turn: { id: iso, provider: 'glm', model, createdAt: new Date(iso) } as BotTurnEntity,
    asked: [{ createdAt: new Date(iso) } as BotMessageEntity],
    answer: [],
  });

  /** A day line where the day changes, a model note where the model does; nothing before the first turn. */
  it('marks a new day and a switched model, and nothing else', () => {
    const blocks = [
      at('2026-10-14T09:00:00', 'glm-5.3'),
      at('2026-10-14T18:00:00', 'glm-5.3'),
      at('2026-10-15T09:00:00', 'glm-5.3'),
      at('2026-10-15T10:00:00', 'glm-4.6'),
    ];
    expect(markersBefore(blocks, 0, true)).toEqual({ day: null, model: null });
    expect(markersBefore(blocks, 1, true)).toEqual({ day: null, model: null });
    expect(markersBefore(blocks, 2, true).day?.getDate()).toBe(15);
    expect(markersBefore(blocks, 2, true).model).toBeNull();
    expect(markersBefore(blocks, 3, true)).toEqual({ day: null, model: blocks[3]?.turn });
  });

  /** The quiet chat names no model: a switch with the tool calls hidden draws no note, the day line stays. */
  it('marks no model switch while the tool calls are hidden', () => {
    const blocks = [at('2026-10-14T09:00:00', 'glm-5.3'), at('2026-10-15T10:00:00', 'glm-4.6')];
    expect(markersBefore(blocks, 1, false).model).toBeNull();
    expect(markersBefore(blocks, 1, false).day?.getDate()).toBe(15);
  });
});

describe('events from Oppenheimer', () => {
  it('opens its turn like your message does, apart from the bot’s answer', () => {
    const [block] = chatTurns(
      conversation([message('e1', 't1', 'event'), message('m2', 't1', 'assistant')], [turn('t1')]),
    );
    expect(block.asked.map((row) => row.id)).toEqual(['e1']);
    expect(block.answer.map((row) => row.id)).toEqual(['m2']);
  });
});

describe('isQuietRoutineRun', () => {
  // What breaks this: a routine checking every half hour and finding nothing
  // leaving a gap in the chat each time while the tool calls are hidden; or the
  // hiding swallowing a run that replied, failed or started a session.
  const tools = (sessionId: string | null = null) =>
    ({
      id: 'a1',
      turnId: 't1',
      role: 'activity',
      steps: [{ callId: 'c1', name: 'nothing_to_report', sessionId, mailDraft: null }],
    }) as unknown as BotMessageEntity;
  const block = (
    status: string,
    answer: BotMessageEntity[],
    asked: BotMessageEntity[] = [],
  ): ChatTurnBlock => ({
    key: 't1',
    turnId: 't1',
    turn: { id: 't1', status } as BotTurnEntity,
    asked,
    answer,
    openedUnseen: asked.length === 0,
  });

  it('leaves out a finished run that only ran tools, until the tool calls show', () => {
    expect(isQuietRoutineRun(block('completed', [tools()]), false)).toBe(true);
    expect(isQuietRoutineRun(block('completed', []), false)).toBe(true);
    expect(isQuietRoutineRun(block('completed', [tools()]), true)).toBe(false);
  });

  it('keeps a run that replied, started a session, failed or still runs', () => {
    const reply = { id: 'r1', turnId: 't1', role: 'assistant' } as BotMessageEntity;
    expect(isQuietRoutineRun(block('completed', [tools(), reply]), false)).toBe(false);
    expect(isQuietRoutineRun(block('completed', [tools('s1')]), false)).toBe(false);
    expect(isQuietRoutineRun(block('failed', [tools()]), false)).toBe(false);
    expect(isQuietRoutineRun(block('running', [tools()]), false)).toBe(false);
  });

  it('keeps a turn you opened, however little it said', () => {
    const asked = { id: 'm1', turnId: 't1', role: 'user' } as BotMessageEntity;
    expect(isQuietRoutineRun(block('completed', [tools()], [asked]), false)).toBe(false);
  });
});

describe('a task wake while the tool calls are hidden', () => {
  // What breaks this: a bot following a project filling the chat with a line
  // for every task that moved, when the reader asked to see only what the
  // bot says; or the hiding swallowing the bot's reply to a wake.
  const wake = (turnId: string) =>
    ({
      id: `e-${turnId}`,
      turnId,
      role: 'event',
      event: { kind: 'task', event: 'status_changed' },
    }) as unknown as BotMessageEntity;
  const ran = (turnId: string) =>
    ({ id: `a-${turnId}`, turnId, role: 'activity', steps: [] }) as unknown as BotMessageEntity;
  const done = (id: string) => ({ id, status: 'completed' }) as BotTurnEntity;
  const blocks = chatTurns(
    conversation(
      [wake('t1'), ran('t1'), wake('t2'), message('r2', 't2', 'assistant')],
      [done('t1'), done('t2')],
    ),
  );

  it('draws no task line, leaves out a wake the bot said nothing to, and keeps its reply', () => {
    const hidden = visibleTurns(blocks, false);
    expect(hidden.map((block) => block.key)).toEqual(['t2']);
    expect(hidden[0].asked).toEqual([]);
    expect(hidden[0].answer.map((row) => row.id)).toEqual(['r2']);
  });

  it('draws every task line once the tool calls show', () => {
    const shown = visibleTurns(blocks, true);
    expect(shown.map((block) => block.asked.map((row) => row.id))).toEqual([['e-t1'], ['e-t2']]);
  });
});

describe('a wake of any kind while the tool calls are hidden', () => {
  // What breaks this: the quiet chat filling with "Checked on session" and
  // "Pull request merged" lines for wakes the bot said nothing to
  // (product/design/bots/quiet-wakes.md §4); or a loop that stopped losing
  // its line, which is the one notice the owner gets that it stopped.
  const event = (id: string, turnId: string | null, payload: Record<string, unknown>) =>
    ({ id, turnId, role: 'event', event: payload }) as unknown as BotMessageEntity;
  const done = (id: string) => ({ id, status: 'completed' }) as BotTurnEntity;
  const blocks = chatTurns(
    conversation(
      [
        event('e1', 't1', { kind: 'session', state: 'completed' }),
        event('e2', 't2', { kind: 'check_back', about: 'the deploy' }),
        event('e3', 't3', { kind: 'pull_request', event: 'pr_merged' }),
        message('r3', 't3', 'assistant'),
        event('e4', null, { kind: 'loop', activity: 'stopped' }),
      ],
      [done('t1'), done('t2'), done('t3')],
    ),
  );

  it('leaves out the wakes the bot said nothing to and draws only its reply to the one it answered', () => {
    const hidden = visibleTurns(blocks, false);
    const t3 = hidden.find((block) => block.key === 't3');
    expect(hidden.some((block) => block.key === 't1' || block.key === 't2')).toBe(false);
    expect(t3?.asked).toEqual([]);
    expect(t3?.answer.map((row) => row.id)).toEqual(['r3']);
  });

  it('leaves out a dream outside any turn whole, so the next turn keeps its day', () => {
    // What breaks this: an empty block standing where the overnight dream was,
    // with no time of its own, so the next morning's turn lost its day divider.
    const dreamt = chatTurns(
      conversation(
        [event('d1', null, { kind: 'dream', activity: 'dreamed' }), message('m1', 't9', 'user')],
        [done('t9')],
      ),
    );
    expect(visibleTurns(dreamt, false).map((block) => block.key)).toEqual(['t9']);
  });

  it('greets in a chat of only a hidden dream, and not in one with older pages to read', () => {
    // What breaks this: a bot whose only message is an overnight dream
    // drawing a blank chat in place of its greeting.
    const onlyDream = chatTurns(
      conversation([event('d1', null, { kind: 'dream', activity: 'dreamed' })], []),
    );
    expect(greets(visibleTurns(onlyDream, false), false)).toBe(true);
    expect(greets(visibleTurns(onlyDream, false), true)).toBe(false);
    expect(greets(visibleTurns(onlyDream, true), false)).toBe(false);
  });

  it('keeps the line of a loop that stopped', () => {
    const hidden = visibleTurns(blocks, false);
    expect(hidden.some((block) => block.asked.some((row) => row.id === 'e4'))).toBe(true);
  });
});

describe('turnTrail', () => {
  const replied = block('completed', [], [said('r', 'assistant', 'Done.')]);
  const ranTools = block('completed', [], [said('a', 'activity', '')]);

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
    expect(turnTrail(block('cancelled', []), 'cancelled', false, true)).toEqual({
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

describe('liveLineFor', () => {
  const step = { callId: 'c1', name: 'web_search' } as BotToolStep;
  const child: BotSubagentProgress = {
    task: 'a',
    state: 'running',
    toolCalls: [],
    startedAt: null,
    durationMs: null,
  };
  const startedAt = new Date('2026-11-27T10:00:00Z');
  const running = { step, subagents: { c1: [child] }, startedAt, writing: false };

  /**
   * What breaks this: the quiet chat's live line naming the running call,
   * counting its subagents or ticking a clock, or staying under the words
   * as they stream in.
   */
  it('shows the call, its subagents and the clock while the tool calls are shown', () => {
    expect(liveLineFor(true, running)).toEqual({ step, subagents: [child], since: startedAt });
    expect(liveLineFor(true, { ...running, writing: true })).not.toBeNull();
  });

  it('is a thinking word alone while they are hidden, and none once words stream in', () => {
    expect(liveLineFor(false, running)).toEqual({
      step: undefined,
      subagents: undefined,
      since: null,
    });
    expect(liveLineFor(false, { ...running, writing: true })).toBeNull();
  });
});
