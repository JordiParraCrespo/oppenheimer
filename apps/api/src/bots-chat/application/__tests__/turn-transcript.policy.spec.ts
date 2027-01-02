import { randomUUID } from 'node:crypto';
import type { BotEngineEvent } from '@oppenheimer/backend-agents';
import { LOOP_GUARD_DATA_KEY } from '@oppenheimer/backend-agents';
import { AppError } from '@oppenheimer/backend-core';
import { newId } from '@oppenheimer/backend-ddd';
import { BotErrors } from '../../../bots/domain/bots.errors';
import { QUIET_DATA_KEY } from '../../domain/follow-ups/bot-routine.policy';
import { MAIL_DRAFT_DATA_KEY } from '../../domain/messages/bot-mail-draft.policy';
import { SHOWN_IMAGES_DATA_KEY } from '../../domain/messages/bot-shown-image.policy';
import { STEP_OUTCOME_DATA_KEY } from '../../domain/messages/bot-step-outcome.policy';
import { carrySkillNudge } from '../../domain/skills/bot-skill-learning.policy';
import { RATE_LIMIT_DATA_KEY } from '../../domain/turns/bot-rate-limit.policy';
import { SUBAGENT_DATA_KEY } from '../../domain/turns/bot-subagent.policy';
import { BotTurnEntity } from '../../domain/turns/bot-turn.entity';
import {
  ADRIFT_ERROR,
  failureKindOf,
  failureReasonOf,
  LOOP_ERROR,
  STALLED_ERROR,
  type TranscriptWrite,
  TurnTranscript,
} from '../turns/turn-transcript.policy';

/**
 * How a turn's engine events become the chat's messages: finished text is a
 * message, a run of tool calls between two of them is one activity line whose
 * steps fill in, the images a call showed are a message of the bot's after
 * its line, text as it streams is only passed on, and the outcome is the
 * engine's `done` with the usage summed.
 */
const turn = () =>
  BotTurnEntity.queue({
    organizationId: newId(),
    botId: newId(),
    requestedByUserId: newId(),
    provider: 'glm',
    model: 'glm-5.3',
    effort: null,
  });

function run(events: BotEngineEvent[]) {
  const transcript = new TurnTranscript(turn());
  const writes: TranscriptWrite[] = events.flatMap((event) => transcript.apply(event));
  return { transcript, writes };
}

const inserted = (writes: TranscriptWrite[]) =>
  writes.flatMap((write) => (write.kind === 'insert' ? [write.message] : []));

describe('TurnTranscript', () => {
  it('passes streamed text on and stores each finished block as a message', () => {
    const { writes, transcript } = run([
      { type: 'text.delta', text: 'Hel' },
      { type: 'text.delta', text: 'lo' },
      { type: 'text.done', text: 'Hello' },
      { type: 'usage', inputTokens: 10, outputTokens: 2, cacheReadTokens: 6, cacheWriteTokens: 1 },
      { type: 'done', reason: 'completed' },
    ]);
    expect(writes.filter((write) => write.kind === 'text')).toHaveLength(2);
    expect(
      inserted(writes).map((message) => [message.role, message.content, message.position]),
    ).toEqual([['assistant', 'Hello', 1]]);
    expect(transcript.result).toEqual({
      reason: 'completed',
      error: null,
      failure: null,
      inputTokens: 10,
      outputTokens: 2,
      cacheReadTokens: 6,
      cacheWriteTokens: 1,
      context: null,
      planLimits: null,
      limited: null,
    });
  });

  // What breaks this: a chat that reconnects mid-turn drawing a stored block
  // again, because the block it was told it is in counts one the conversation
  // never stored (only whitespace) or misses one it did.
  it('places each delta in the block it belongs to, counting only blocks it stored', () => {
    const { writes } = run([
      { type: 'text.delta', text: 'One' },
      { type: 'text.done', text: 'One' },
      { type: 'text.delta', text: '  ' },
      { type: 'text.done', text: '  ' },
      { type: 'tool.started', callId: 'a', name: 'web_search', input: {} },
      { type: 'text.delta', text: 'Two' },
      { type: 'done', reason: 'completed' },
    ]);
    expect(
      writes.flatMap((write): ([number, string] | 'settled')[] => {
        if (write.kind === 'text') return [[write.block, write.text]];
        return write.kind === 'settled' ? ['settled'] : [];
      }),
    ).toEqual([[0, 'One'], 'settled', [1, '  '], 'settled', [1, 'Two']]);
    expect(writes.findIndex((write) => write.kind === 'settled')).toBeGreaterThan(
      writes.findIndex((write) => write.kind === 'insert'),
    );
  });

  it('stores a call’s own words without the skill reminder that rode its result to the model', () => {
    const { writes } = run([
      { type: 'tool.started', callId: 'a', name: 'get_session', input: {} },
      {
        type: 'tool.finished',
        callId: 'a',
        name: 'get_session',
        output: carrySkillNudge('running', true),
        isError: false,
      },
      { type: 'done', reason: 'completed' },
    ]);
    expect(inserted(writes)[0]?.steps[0]?.output).toBe('running');
  });

  it('gathers a run of tool calls into one activity line and fills in what each answered', () => {
    const { writes } = run([
      { type: 'tool.started', callId: 'a', name: 'web_search', input: { q: 'x' } },
      { type: 'tool.started', callId: 'b', name: 'web_fetch', input: { url: 'u' } },
      { type: 'tool.finished', callId: 'a', name: 'web_search', output: 'found', isError: false },
      { type: 'tool.finished', callId: 'b', name: 'web_fetch', output: 'nope', isError: true },
      { type: 'text.done', text: 'Done.' },
      { type: 'tool.started', callId: 'c', name: 'web_search', input: {} },
      { type: 'done', reason: 'completed' },
    ]);
    const messages = inserted(writes);
    expect(messages.map((message) => [message.role, message.position])).toEqual([
      ['activity', 1],
      ['assistant', 2],
      ['activity', 3],
    ]);
    expect(messages[0].steps).toEqual([
      {
        callId: 'a',
        name: 'web_search',
        input: { q: 'x' },
        output: 'found',
        isError: false,
        sessionId: null,
        subagents: null,
        allowedBy: null,
        mailDraft: null,
        visual: null,
        rateLimit: null,
        outcome: null,
      },
      {
        callId: 'b',
        name: 'web_fetch',
        input: { url: 'u' },
        output: 'nope',
        isError: true,
        sessionId: null,
        subagents: null,
        allowedBy: null,
        mailDraft: null,
        visual: null,
        rateLimit: null,
        outcome: null,
      },
    ]);
  });

  it('keeps on a step what became of a call that did not do its work, one that errored included', () => {
    const outcome = { kind: 'failed', reason: 'Exit code 1' };
    const finished = (callId: string, isError: boolean, stored: string) => ({
      type: 'tool.finished' as const,
      callId,
      name: 'run_command',
      output: 'x',
      isError,
      data: { [STEP_OUTCOME_DATA_KEY]: stored },
    });
    const started = (callId: string) => ({
      type: 'tool.started' as const,
      callId,
      name: 'run_command',
      input: {},
    });
    const { writes } = run([
      started('a'),
      started('b'),
      started('c'),
      finished('a', false, JSON.stringify(outcome)),
      finished('b', false, '{"kind":'),
      finished('c', true, JSON.stringify(outcome)),
    ]);
    const steps = inserted(writes).flatMap((message) => message.steps);
    expect(steps.map((step) => step.outcome)).toEqual([outcome, null, outcome]);
  });

  it('says a call the loop guard refused as a code, beside its words', () => {
    const { writes } = run([
      { type: 'tool.started', callId: 'a', name: 'search', input: {} },
      {
        type: 'tool.finished',
        callId: 'a',
        name: 'search',
        output: 'Not run: same call.',
        isError: true,
        data: { [LOOP_GUARD_DATA_KEY]: 'refused' },
      },
    ]);
    expect(inserted(writes)[0]?.steps[0]?.outcome).toEqual({
      kind: 'failed',
      reason: 'Not run: same call.',
      cause: { code: 'loopGuard', values: {} },
    });
  });

  it('keeps the session a call says it started on its step, never read from its words nor from a call that failed', () => {
    const { writes } = run([
      { type: 'tool.started', callId: 'a', name: 'sessions_start', input: {} },
      { type: 'tool.started', callId: 'b', name: 'sessions_start', input: {} },
      { type: 'tool.started', callId: 'c', name: 'sessions_start', input: {} },
      {
        type: 'tool.finished',
        callId: 'c',
        name: 'sessions_start',
        output: 'The host refused.',
        isError: true,
        data: { sessionId: 's-3' },
      },
      {
        type: 'tool.finished',
        callId: 'a',
        name: 'sessions_start',
        output: 'The agent is on it.',
        isError: false,
        data: { sessionId: 's-1' },
      },
      {
        type: 'tool.finished',
        callId: 'b',
        name: 'sessions_start',
        output: 'Started session s-2 on host h-1.',
        isError: false,
      },
    ]);
    const [activity] = inserted(writes);
    expect(activity.steps.map((step) => [step.callId, step.sessionId])).toEqual([
      ['a', 's-1'],
      ['b', null],
      ['c', null],
    ]);
  });

  it('keeps the draft a mail call saved on its step, and none from a draft it could not read', () => {
    const draft = {
      saved: 'created',
      draftId: 'd1',
      link: 'https://mail.google.com/mail/?authuser=ana%40acme.test#drafts?compose=dm1',
      mail: {
        kind: 'new',
        connectionId: '22222222-2222-4222-8222-222222222222',
        accountEmail: 'ana@acme.test',
        from: { email: 'ana@acme.test', name: null },
        to: ['bo@client.test'],
        cc: [],
        bcc: [],
        recipientsFromMail: false,
        subject: 'Invoice 42',
        body: 'Paid',
        signature: true,
        original: null,
        threadId: null,
        attachments: [],
        draftId: null,
        draftMessageId: null,
      },
    };
    const { writes } = run([
      { type: 'tool.started', callId: 'a', name: 'create_draft', input: {} },
      { type: 'tool.started', callId: 'b', name: 'create_draft', input: {} },
      {
        type: 'tool.finished',
        callId: 'a',
        name: 'create_draft',
        output: 'Draft saved',
        isError: false,
        data: { [MAIL_DRAFT_DATA_KEY]: JSON.stringify(draft) },
      },
      {
        type: 'tool.finished',
        callId: 'b',
        name: 'create_draft',
        output: 'Draft saved',
        isError: false,
        data: { [MAIL_DRAFT_DATA_KEY]: JSON.stringify({ draftId: 'd2' }) },
      },
    ]);
    const [activity] = inserted(writes);
    expect(activity.steps.map((step) => step.mailDraft)).toEqual([draft, null]);
  });

  it('keeps the subagents a delegate call ran on its step, and counts their tokens and cache as the turn’s', () => {
    const runs = [
      {
        task: 'Check build-01',
        status: 'completed',
        result: 'Online',
        toolCalls: ['list_hosts'],
        inputTokens: 300,
        outputTokens: 40,
        cacheReadTokens: 250,
        cacheWriteTokens: 20,
        durationMs: 2_000,
      },
      {
        task: 'Check build-02',
        status: 'failed',
        result: 'model overloaded',
        toolCalls: [],
        inputTokens: 50,
        outputTokens: 0,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
        durationMs: 800,
      },
    ];
    const { writes, transcript } = run([
      { type: 'tool.started', callId: 'a', name: 'delegate', input: { tasks: [] } },
      { type: 'usage', inputTokens: 10, outputTokens: 2, cacheReadTokens: 4 },
      {
        type: 'tool.finished',
        callId: 'a',
        name: 'delegate',
        output: '2 subagents ran; 1 did not complete.',
        isError: false,
        data: { [SUBAGENT_DATA_KEY]: JSON.stringify(runs) },
      },
      { type: 'done', reason: 'completed' },
    ]);
    const [activity] = inserted(writes);
    expect(activity.steps[0]?.subagents).toEqual(runs);
    // Their cache's share counts too, or /usage reads a cached child's input as fresh.
    expect(transcript.result).toMatchObject({
      inputTokens: 360,
      outputTokens: 42,
      cacheReadTokens: 254,
      cacheWriteTokens: 20,
    });
  });

  // What breaks this: a turn that folded what it read into a summary saying
  // nothing about it, so the person cannot tell why the bot forgot a detail;
  // or the calls after the fold drawn on the same line as those before it.
  it('stores a line where the turn compacted, and starts a new activity line after it', () => {
    const subject = turn();
    const transcript = new TurnTranscript(subject);
    const writes = [
      { type: 'tool.started', callId: 'a', name: 'list_mail', input: {} },
      { type: 'tool.finished', callId: 'a', name: 'list_mail', output: 'ok', isError: false },
      { type: 'compacted', tokensBefore: 92_000, tokensAfter: 21_000 },
      { type: 'tool.started', callId: 'b', name: 'list_mail', input: {} },
    ].flatMap((event) => transcript.apply(event as BotEngineEvent));
    const messages = inserted(writes);
    expect(messages.map((message) => message.role)).toEqual(['activity', 'event', 'activity']);
    expect(messages[1]).toMatchObject({
      turnId: subject.id,
      event: { kind: 'compaction', tokensBefore: 92_000, tokensAfter: 21_000 },
    });
    expect(messages.map((message) => message.position)).toEqual([1, 2, 3]);
  });

  // What breaks this: a goal whose turn the provider refused for a limit
  // with a known reset pausing for the person, when it could wait the limit
  // out and go on by itself, as it does for a tool's limit.
  it('holds a turn the provider refused for a limit until the time the provider named', () => {
    const transcript = new TurnTranscript(turn());
    transcript.apply({
      type: 'done',
      reason: 'failed',
      error: 'rate limited',
      failure: 'rate_limit',
      rateLimit: { resetAt: new Date('2026-11-09T12:00:00.000Z') },
    });
    expect(transcript.result.limited).toEqual({
      system: 'GLM',
      resetAt: new Date('2026-11-09T12:00:00.000Z'),
    });
  });

  it('holds a turn refused for a spent plan until the spent window resets, and none without a time', () => {
    const spent = new TurnTranscript(turn());
    spent.apply({
      type: 'usage',
      inputTokens: 1,
      outputTokens: 1,
      limits: {
        fiveHour: { usedPercent: 40, resetsAt: new Date('2026-11-09T11:00:00.000Z') },
        sevenDay: { usedPercent: 100, resetsAt: new Date('2026-11-12T09:00:00.000Z') },
      },
    });
    spent.apply({ type: 'done', reason: 'failed', error: 'quota', failure: 'usage_limit' });
    expect(spent.result.limited?.resetAt).toEqual(new Date('2026-11-12T09:00:00.000Z'));

    const unknown = new TurnTranscript(turn());
    unknown.apply({ type: 'done', reason: 'failed', error: 'quota', failure: 'usage_limit' });
    expect(unknown.result.limited).toBeNull();
  });

  // What breaks this: a goal's next turn queued the moment this one ends,
  // running straight into the limit again and spending a continuation on it.
  it('ends a turn holding the latest time a system its tools called asked it to wait until', () => {
    const limited = (callId: string, resetAt: string) => ({
      type: 'tool.finished' as const,
      callId,
      name: 'archive_mail',
      output: 'MAIL_008: Gmail is limiting our requests',
      isError: true,
      data: { [RATE_LIMIT_DATA_KEY]: JSON.stringify({ system: 'Gmail', resetAt }) },
    });
    const transcript = new TurnTranscript(turn());
    const writes: TranscriptWrite[] = [];
    for (const event of [
      { type: 'tool.started' as const, callId: 'a', name: 'archive_mail', input: {} },
      { type: 'tool.started' as const, callId: 'b', name: 'archive_mail', input: {} },
      limited('a', '2026-11-02T10:02:00.000Z'),
      limited('b', '2026-11-02T10:01:00.000Z'),
      { type: 'done' as const, reason: 'completed' as const },
    ]) {
      writes.push(...transcript.apply(event));
    }
    const steps = inserted(writes).flatMap((message) => message.steps);
    transcript.endTurn(new Date('2026-11-02T10:00:00.000Z'), null);
    expect(transcript.result.limited).toEqual({
      system: 'Gmail',
      resetAt: new Date('2026-11-02T10:02:00.000Z'),
    });
    // Each step keeps its own limit and is stored as no error: the chat draws it as a wait.
    expect(steps.map((step) => step.isError)).toEqual([false, false]);
    expect(steps.map((step) => step.rateLimit?.resetAt)).toEqual([
      new Date('2026-11-02T10:02:00.000Z'),
      new Date('2026-11-02T10:01:00.000Z'),
    ]);
  });

  it('keeps text a failed turn streamed but never finished, and says why it failed', () => {
    const { writes, transcript } = run([
      { type: 'text.delta', text: 'Half an ans' },
      { type: 'done', reason: 'failed', error: 'model overloaded', failure: 'unavailable' },
    ]);
    expect(inserted(writes).map((message) => message.content)).toEqual(['Half an ans']);
    expect(transcript.result).toMatchObject({
      reason: 'failed',
      error: 'model overloaded',
      failure: 'unavailable',
    });
  });

  it('passes a retry wait on to the stream and stores nothing for it', () => {
    const { writes, transcript } = run([
      { type: 'retrying', reason: 'rate_limit', delayMs: 30_000 },
      { type: 'done', reason: 'completed' },
    ]);
    expect(writes).toEqual([{ kind: 'retrying', reason: 'rate_limit' }]);
    expect(transcript.result.reason).toBe('completed');
  });

  // The chat says from the kind whether a retry can help; a failure the
  // engine did not name must still read as one, never as no failure.
  it('ends a failed turn with the kind of failure the engine named, other when it named none', () => {
    const named = turn();
    named.start(new Date());
    const transcript = new TurnTranscript(named);
    transcript.apply({ type: 'done', reason: 'failed', error: 'bad key', failure: 'credential' });
    transcript.endTurn(new Date(), null);
    expect(named.failure).toBe('credential');

    const unnamed = turn();
    unnamed.start(new Date());
    const quiet = new TurnTranscript(unnamed);
    quiet.apply({ type: 'done', reason: 'failed', error: 'odd' });
    quiet.endTurn(new Date(), null);
    expect(unnamed.failure).toBe('other');
  });

  // What breaks this: a routine's run that calls nothing_to_report and then
  // says its blocker again (2026-11-12, every run for hours) putting that
  // message in the chat, and counting as unread for the spend guard.
  it('keeps and passes on nothing the bot writes after a nothing_to_report call that went through', () => {
    const { writes } = run([
      { type: 'tool.started', callId: 'q', name: 'nothing_to_report', input: {} },
      {
        type: 'tool.finished',
        callId: 'q',
        name: 'nothing_to_report',
        output: 'Noted',
        isError: false,
      },
      { type: 'text.delta', text: 'Still closed.' },
      { type: 'text.done', text: 'Still closed.' },
      { type: 'text.delta', text: 'Again.' },
      { type: 'done', reason: 'completed' },
    ]);
    expect(writes.filter((write) => write.kind === 'text')).toEqual([]);
    expect(inserted(writes).map((message) => message.role)).toEqual(['activity']);
  });

  // What breaks this: a follow-up's unchanged check telling the person
  // "still not healthy" every few minutes, because only nothing_to_report
  // could end a turn quiet.
  it('ends the turn quiet after any call whose answer says so, taking back what it said before', () => {
    const { writes } = run([
      { type: 'text.done', text: 'Still 503.' },
      { type: 'tool.started', callId: 'r', name: 'report_check', input: {} },
      {
        type: 'tool.finished',
        callId: 'r',
        name: 'report_check',
        output: 'Recorded',
        isError: false,
        data: { [QUIET_DATA_KEY]: 'true' },
      },
      { type: 'text.done', text: 'Nothing new.' },
      { type: 'done', reason: 'completed' },
    ]);
    const said = inserted(writes).filter((message) => message.role === 'assistant');
    expect(said.map((message) => message.content)).toEqual(['Still 503.']);
    expect(writes.filter((write) => write.kind === 'unsay')).toEqual([
      { kind: 'unsay', messageIds: said.map((message) => message.id) },
    ]);
  });

  it('keeps what the bot says once it did something else, was steered, or the quiet call failed', () => {
    const quiet = (isError: boolean): BotEngineEvent[] => [
      { type: 'tool.started', callId: 'q', name: 'nothing_to_report', input: {} },
      { type: 'tool.finished', callId: 'q', name: 'nothing_to_report', output: 'Noted', isError },
    ];
    const said: BotEngineEvent[] = [
      { type: 'text.done', text: 'Started a new one.' },
      { type: 'done', reason: 'completed' },
    ];
    const contents = (events: BotEngineEvent[]) =>
      inserted(run(events).writes)
        .filter((message) => message.role === 'assistant')
        .map((message) => message.content);

    expect(
      contents([
        ...quiet(false),
        { type: 'tool.started', callId: 'b', name: 'sessions_start', input: {} },
        {
          type: 'tool.finished',
          callId: 'b',
          name: 'sessions_start',
          output: 'ok',
          isError: false,
        },
        ...said,
      ]),
    ).toEqual(['Started a new one.']);
    expect(
      contents([
        ...quiet(false),
        { type: 'steered', callId: 'q', steers: [{ id: randomUUID(), text: 'And?' }] },
        ...said,
      ]),
    ).toEqual(['Started a new one.']);
    expect(contents([...quiet(true), ...said])).toEqual(['Started a new one.']);
  });

  // What breaks this: the bot narrating the blocker before it calls
  // nothing_to_report ("Still closed, and you already know"), which was the
  // same line in the chat every half hour.
  it('takes back the words a turn stored before it ended quiet, and none of a turn that went on', () => {
    const before: BotEngineEvent[] = [
      { type: 'text.done', text: 'Still closed, and you know.' },
      { type: 'tool.started', callId: 'q', name: 'nothing_to_report', input: {} },
      {
        type: 'tool.finished',
        callId: 'q',
        name: 'nothing_to_report',
        output: 'Noted',
        isError: false,
      },
    ];
    const quietEnd = run([...before, { type: 'done', reason: 'completed' }]).writes;
    const said = inserted(quietEnd).filter((message) => message.role === 'assistant');
    expect(quietEnd.filter((write) => write.kind === 'unsay')).toEqual([
      { kind: 'unsay', messageIds: said.map((message) => message.id) },
    ]);

    const wentOn = run([
      ...before,
      { type: 'tool.started', callId: 'b', name: 'sessions_start', input: {} },
      { type: 'tool.finished', callId: 'b', name: 'sessions_start', output: 'ok', isError: false },
      { type: 'done', reason: 'completed' },
    ]).writes;
    expect(wentOn.filter((write) => write.kind === 'unsay')).toEqual([]);
  });

  it('puts the images a show_image call stored after its line, as the bot’s, and opens a new line for the next call', () => {
    const image = { id: randomUUID(), mimeType: 'image/png', sizeBytes: 68, name: 'Revenue' };
    const { writes } = run([
      { type: 'tool.started', callId: 'a', name: 'show_image', input: {} },
      {
        type: 'tool.finished',
        callId: 'a',
        name: 'show_image',
        output: 'Shown',
        isError: false,
        data: { [SHOWN_IMAGES_DATA_KEY]: JSON.stringify([image, { id: 7 }]) },
      },
      { type: 'tool.started', callId: 'b', name: 'web_fetch', input: {} },
      { type: 'tool.started', callId: 'c', name: 'show_image', input: {} },
      {
        type: 'tool.finished',
        callId: 'c',
        name: 'show_image',
        output: 'Refused',
        isError: true,
        data: { [SHOWN_IMAGES_DATA_KEY]: JSON.stringify([image]) },
      },
    ]);
    expect(
      inserted(writes).map((message) => [message.role, message.position, message.attachments]),
    ).toEqual([
      ['activity', 1, []],
      ['assistant', 2, [image]],
      ['activity', 3, []],
    ]);
  });

  // What breaks this: a steer closing the line while a second call on it
  // still runs, so that call's end found no line and was dropped with its
  // session, images and subagents (Claude Code reports two calls, then each end).
  it('keeps the end of a call still running when a steer closes its line, and opens a new line after the steer', () => {
    const { writes } = run([
      { type: 'tool.started', callId: 'a', name: 'web_fetch', input: {} },
      { type: 'tool.started', callId: 'b', name: 'sessions_start', input: {} },
      { type: 'tool.finished', callId: 'a', name: 'web_fetch', output: 'page', isError: false },
      { type: 'steered', callId: 'a', steers: [{ id: 'message-1', text: 'Use Tokyo time.' }] },
      {
        type: 'tool.finished',
        callId: 'b',
        name: 'sessions_start',
        output: 'Started',
        isError: false,
        data: { sessionId: 'session-1' },
      },
      { type: 'tool.started', callId: 'c', name: 'web_fetch', input: {} },
    ]);
    const line = inserted(writes)[0];
    expect(line?.steps.map((step) => [step.callId, step.output, step.sessionId])).toEqual([
      ['a', 'page', null],
      ['b', 'Started', 'session-1'],
    ]);
    expect(writes.filter((write) => write.kind === 'steer')).toEqual([
      { kind: 'steer', messageId: 'message-1', position: 2 },
    ]);
    // The call after the steer is a line of its own, after it.
    expect(inserted(writes).map((message) => [message.role, message.position])).toEqual([
      ['activity', 1],
      ['activity', 3],
    ]);
  });

  // What breaks this: a turn the watch stopped ending as cancelled, so the
  // chat says the person stopped it and a goal reads it as their Stop.
  it('fails a turn its model left silent, that looped, or that drifted, saying so, and keeps what it wrote', () => {
    for (const [interruption, error] of [
      ['stalled', STALLED_ERROR],
      ['loop', LOOP_ERROR],
      ['adrift', ADRIFT_ERROR],
    ] as const) {
      const subject = turn();
      subject.start(new Date());
      const transcript = new TurnTranscript(subject);
      const writes = [
        { type: 'text.delta', text: 'Working on it' },
        { type: 'done', reason: 'cancelled' },
      ].flatMap((event) => transcript.apply(event as BotEngineEvent));
      transcript.endTurn(new Date(), interruption);
      expect(inserted(writes).map((message) => message.content)).toEqual(['Working on it']);
      expect(subject.status).toBe('failed');
      expect(subject.error).toBe(error);
      expect(subject.failure).toBe(interruption);
    }
  });

  // What breaks this: a run given a step limit (a subagent) ending as
  // completed when it ran out, so it stopped mid-work and said nothing.
  it('fails a run that ran out of the steps it was given, and keeps what it wrote', () => {
    const subject = turn();
    subject.start(new Date());
    const transcript = new TurnTranscript(subject);
    const writes = [
      { type: 'text.delta', text: 'Checking the hosts' },
      { type: 'done', reason: 'max_steps' },
    ].flatMap((event) => transcript.apply(event as BotEngineEvent));
    transcript.endTurn(new Date(), null);
    expect(inserted(writes).map((message) => message.content)).toEqual(['Checking the hosts']);
    expect(subject.status).toBe('failed');
    expect(subject.failure).toBe('step_limit');
  });

  // What breaks this: the meter reading the first answer's context, not the
  // last; a later usage event with no limits wiping the plan windows.
  it('ends the turn with the context of its last answer and the last plan limits said', () => {
    const subject = turn();
    subject.start(new Date());
    const transcript = new TurnTranscript(subject);
    const fiveHour = { usedPercent: 20.5, resetsAt: new Date(1_793_040_000_000) };
    const events: BotEngineEvent[] = [
      {
        type: 'usage',
        inputTokens: 10,
        outputTokens: 2,
        context: { tokens: 10, window: 200_000 },
        limits: { fiveHour, sevenDay: null },
      },
      { type: 'usage', inputTokens: 40, outputTokens: 5, context: { tokens: 40, window: 200_000 } },
      { type: 'done', reason: 'completed' },
    ];
    for (const event of events) transcript.apply(event);
    transcript.endTurn(new Date(), null);
    expect(subject.context).toEqual({ tokens: 40, window: 200_000 });
    expect(subject.planLimits).toEqual({ fiveHour, sevenDay: null });
  });

  it('ends a turn Stop cancelled as cancelled', () => {
    const subject = turn();
    subject.start(new Date());
    const transcript = new TurnTranscript(subject);
    transcript.apply({ type: 'done', reason: 'cancelled' });
    transcript.endTurn(new Date(), 'stop');
    expect(subject.status).toBe('cancelled');
    expect(subject.error).toBeNull();
  });

  // The chat reads the "…" as a cut: pages counted "at least".
  it.each([
    [2_001, `${'x'.repeat(2_000)}…`],
    [2_000, 'x'.repeat(2_000)],
  ])('keeps the start of an answer of %i characters', (length, kept) => {
    const { writes } = run([
      { type: 'tool.started', callId: 'a', name: 'web_fetch', input: {} },
      {
        type: 'tool.finished',
        callId: 'a',
        name: 'web_fetch',
        output: 'x'.repeat(length),
        isError: false,
      },
    ]);
    expect(inserted(writes)[0].steps[0].output).toBe(kept);
  });
});

/**
 * A turn that throws before or around its engine: a provider with no key is
 * fixed in Settings (a retry cannot help), ChatGPT refreshing its sign-in
 * passes, anything else is not known.
 */
describe('failureKindOf', () => {
  it('reads a missing key as a credential failure and a refreshing sign-in as a passing one', () => {
    expect(failureKindOf(new AppError(BotErrors.PROVIDER_KEY_MISSING))).toBe('credential');
    expect(failureKindOf(new AppError(BotErrors.CHATGPT_REFRESHING))).toBe('unavailable');
    expect(failureKindOf(new AppError(BotErrors.NOT_FOUND))).toBe('other');
    expect(failureKindOf(new Error('boom'))).toBe('other');
  });
});

describe('failureReasonOf', () => {
  it('shows the start of an engine’s long error, cut before an emoji and not inside it', () => {
    const kept = 'x'.repeat(499);
    expect(failureReasonOf(new Error(`${kept}😀`))).toBe(kept);
  });
});
