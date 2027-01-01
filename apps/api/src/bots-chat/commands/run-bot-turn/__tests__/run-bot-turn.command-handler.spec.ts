import { randomUUID } from 'node:crypto';
import {
  type BotTurnRequest,
  FakeBotEngine,
  type FakeScriptEvent,
} from '@oppenheimer/backend-agents';
import { AppError, type Clock, Duration, FakeClock } from '@oppenheimer/backend-core';
import { newId } from '@oppenheimer/backend-ddd';
import { type ErrorReportContext, ErrorReporter } from '@oppenheimer/backend-error-reporting';
import type { UserId } from '@oppenheimer/shared';
import { None, Some } from 'oxide.ts';
import { turnCredentialsFake } from '../../../../bots/__tests__/bots-ports.spec-support';
import type { TurnCredentialsPort } from '../../../../bots/application/model-access/turn-credentials.port';
import { BotErrors } from '../../../../bots/domain/bots.errors';
import {
  botMessageRepositoryFake,
  botTurnRepositoryFake,
} from '../../../__tests__/bot-chat-ports.spec-support';
import {
  botChannelReplyResolverFake,
  botTurnAftermathPolicyFake,
} from '../../../__tests__/bots-chat-collaborators.spec-support';
import { CALL_AT, CALL_CLOCK } from '../../../__tests__/call-clock.spec-support';
import { BotChannelAsItGoesFactory } from '../../../application/channels/bot-channel-as-it-goes.factory';
import { BotSteeringFactory } from '../../../application/turns/bot-steering.factory';
import { BotTurnClosePolicy } from '../../../application/turns/bot-turn-close.policy';
import type { BotTurnContextResolver } from '../../../application/turns/bot-turn-context.resolver';
import { BotTurnFailureReportPolicy } from '../../../application/turns/bot-turn-failure-report.policy';
import { BotTurnKeyFailoverResolver } from '../../../application/turns/bot-turn-key-failover.resolver';
import { BotTurnStoreResolver } from '../../../application/turns/bot-turn-store.resolver';
import { TurnCancelWatchFactory } from '../../../application/turns/turn-cancel-watch.factory';
import { TurnWriteFactory } from '../../../application/turns/turn-write.factory';
import {
  type BotMessageRepositoryPort,
  TurnGoneError,
} from '../../../database/bot-message.repository.port';
import type {
  BotSteerTaken,
  BotTurnRepositoryPort,
} from '../../../database/bot-turn.repository.port';
import { BotTurnEntity } from '../../../domain/turns/bot-turn.entity';
import type { BotStreamPort } from '../../../infrastructure/bot-stream.port';
import { RunBotTurnCommand } from '../run-bot-turn.command';
import { RunBotTurnCommandHandler } from '../run-bot-turn.command-handler';

/**
 * Running one turn against a scripted engine: it is claimed before it runs and
 * a bot already busy leaves it queued; the bot's messages are stored and the
 * turn ends with the engine's outcome and usage; a failure in the engine or in
 * reading what the turn needs fails it with words; Stop aborts the engine; and
 * a turn found running is failed rather than run twice. What its sender
 * steers in is taken at each tool call, by the steer policy, and put after
 * the line of the call that carried it, unless what was read says the turn
 * takes none. A turn with nothing left to say ends without running the engine.
 * A turn deleted under its worker (its bot deleted mid-turn) stops without
 * being reported; any other write Postgres refuses is reported as `storage`.
 */
class RecordingReporter extends ErrorReporter {
  readonly enabled = true;
  readonly reports: { error: unknown; context?: ErrorReportContext }[] = [];
  capture(error: unknown, context?: ErrorReportContext): string {
    this.reports.push({ error, context });
    return 'id';
  }
  async flush(): Promise<boolean> {
    return true;
  }
}

function queued(status: 'queued' | 'running' = 'queued') {
  const turn = BotTurnEntity.queue({
    organizationId: newId(),
    botId: newId(),
    requestedByUserId: newId(),
    provider: 'glm',
    model: 'glm-5.3',
    effort: null,
  });
  return status === 'running'
    ? BotTurnEntity.create({ id: turn.id, props: { ...turn.getProps(), status: 'running' } })
    : turn;
}

function setup(
  turn: BotTurnEntity | null,
  script: (request: BotTurnRequest) => AsyncIterable<FakeScriptEvent> | FakeScriptEvent[],
  options: {
    claim?: 'claimed' | 'busy' | 'lost';
    cancel?: boolean;
    resolve?: Error;
    steers?: BotTurnEntity[][];
    /** What was read says the turn has nothing left to say. */
    nothingToSay?: boolean;
    /** Whether the turn may take what the person sends meanwhile; it may unless said. */
    takesSteers?: boolean;
    /** The provider's keys, in the order a turn tries them; one unless said. */
    keys?: string[];
    /** The time as the turn reads it; one that stands still unless said. */
    clock?: Clock;
  } = {},
) {
  const { clock = CALL_CLOCK } = options;
  const keys = options.keys ?? ['key'];
  let current = 0;
  const credentialOf = (index: number) => ({ apiKey: keys[index], keyId: `id-${keys[index]}` });
  const credentials = {
    spent: vi.fn(async () => {
      if (current + 1 >= keys.length) return null;
      current += 1;
      return credentialOf(current);
    }),
    worked: vi.fn(async () => undefined),
  } satisfies Pick<TurnCredentialsPort, 'spent' | 'worked'>;
  const waiting = [...(options.steers ?? [])];
  const turns = {
    findForRun: vi.fn(async () => (turn ? Some(turn) : None)),
    claim: vi.fn(async () => options.claim ?? 'claimed'),
    finish: vi.fn(async () => true),
    isCancelRequested: vi.fn(async () => options.cancel ?? false),
    takeSteers: vi.fn(async (_running: BotTurnEntity, takes: (steer: BotTurnEntity) => boolean) =>
      (waiting.shift() ?? []).filter(takes).map(
        (steer): BotSteerTaken => ({
          turnId: steer.id,
          messageId: `message-of-${steer.id}`,
          text: 'Use Tokyo time instead.',
        }),
      ),
    ),
  } satisfies Partial<BotTurnRepositoryPort>;
  const messages = {
    insert: vi.fn<BotMessageRepositoryPort['insert']>(async () => undefined),
    saveSteps: vi.fn(async () => undefined),
    placeSteer: vi.fn(async () => undefined),
  } satisfies Partial<BotMessageRepositoryPort>;
  /** What reached the bot's stream, in order. */
  const heard: string[] = [];
  const stream = {
    publish: vi.fn(async (_botId: string, event: { type: string }) => {
      heard.push(event.type);
    }),
    write: vi.fn(async (_botId: string, _turnId: string, block: number, text: string) => {
      heard.push(`write ${block} ${text}`);
    }),
    settle: vi.fn(async () => {
      heard.push('settle');
    }),
    forget: vi.fn(async () => {
      heard.push('forget');
    }),
    inFlight: vi.fn(async () => []),
    subscribe: vi.fn(),
  } satisfies BotStreamPort;
  const context = {
    resolve: vi.fn(async (_turn: BotTurnEntity, _now: Date) => {
      if (options.resolve) throw options.resolve;
      if (options.nothingToSay) return null;
      return {
        request: {
          provider: 'glm' as const,
          apiKey: keys[current],
          model: 'glm-5.3',
          effort: null,
          systemPrompt: 'You are a bot.',
          history: [],
          message: 'Hi',
          tools: [],
        },
        takesSteers: options.takesSteers ?? true,
        credential: credentialOf(current),
      };
    }),
  };
  const summaries = botTurnAftermathPolicyFake({ afterTurn: async () => undefined });
  // An exception: the real resolver reads through some twenty collaborators, none of them in play here.
  const contexts = context as unknown as BotTurnContextResolver;
  const reporter = new RecordingReporter();
  const writes = new TurnWriteFactory(botMessageRepositoryFake(messages), stream, clock);
  const store = new BotTurnStoreResolver(botTurnRepositoryFake(turns));
  const handler = new RunBotTurnCommandHandler(
    store,
    contexts,
    new TurnCancelWatchFactory(botTurnRepositoryFake(turns)),
    new BotTurnClosePolicy(store, stream, writes, summaries),
    new BotTurnKeyFailoverResolver(
      new FakeBotEngine(script),
      turnCredentialsFake(credentials),
      contexts,
      new BotSteeringFactory(botTurnRepositoryFake(turns)),
      clock,
    ),
    writes,
    new BotTurnFailureReportPolicy(reporter),
    new BotChannelAsItGoesFactory(botChannelReplyResolverFake()),
    clock,
  );
  return { handler, turns, messages, stream, summaries, heard, context, reporter, credentials };
}

const run = (handler: RunBotTurnCommandHandler, turnId: string) =>
  handler.execute(new RunBotTurnCommand({ turnId }));

const outOfCredit = {
  type: 'done' as const,
  reason: 'failed' as const,
  error: 'Your credit balance is too low',
  failure: 'usage_limit' as const,
};

describe('RunBotTurnCommandHandler', () => {
  // What breaks this: a workspace with a second key still sees "out of credit" and no answer.
  it('runs the turn again on the next key when the first is out of credit, saying nothing of it', async () => {
    const turn = queued();
    const clock = new FakeClock(CALL_CLOCK.now());
    const refusedAt = clock.now().add(Duration.minutes(1)).toDate();
    const answeredAt = clock.now().add(Duration.minutes(2)).toDate();
    const { handler, messages, credentials, context } = setup(
      turn,
      (request) => {
        // Each attempt takes the provider a minute.
        clock.advance(Duration.minutes(1));
        return request.apiKey === 'spent'
          ? [outOfCredit]
          : [
              { type: 'text.done', text: 'Hello' },
              { type: 'done', reason: 'completed' },
            ];
      },
      { keys: ['spent', 'fresh'], clock },
    );
    await run(handler, turn.id);
    expect(credentials.spent).toHaveBeenCalledWith(
      turn.organizationId,
      'glm',
      { apiKey: 'spent', keyId: 'id-spent' },
      refusedAt,
    );
    // Read afresh, so the turn's reviewers and subagents run on the new key too.
    expect(context.resolve.mock.calls).toEqual([
      [turn, CALL_AT],
      [turn, refusedAt],
    ]);
    expect(messages.insert).toHaveBeenCalledTimes(1);
    expect(messages.insert).toHaveBeenCalledWith(expect.objectContaining({ content: 'Hello' }));
    expect(turn).toMatchObject({ status: 'completed', startedAt: CALL_AT, endedAt: answeredAt });
    expect(credentials.worked).toHaveBeenCalledWith(turn.organizationId, 'glm', {
      apiKey: 'fresh',
      keyId: 'id-fresh',
    });
  });

  // What breaks this: a provider that retried once before refusing for credit leaves the turn failed.
  it('still moves to the next key after a retry notice, which says nothing of the turn', async () => {
    const turn = queued();
    const { handler, context } = setup(
      turn,
      (request): FakeScriptEvent[] =>
        request.apiKey === 'spent'
          ? [{ type: 'retrying', reason: 'unavailable', delayMs: null }, outOfCredit]
          : [
              { type: 'text.done', text: 'Hello' },
              { type: 'done', reason: 'completed' },
            ],
      { keys: ['spent', 'fresh'] },
    );
    await run(handler, turn.id);
    expect(context.resolve).toHaveBeenCalledTimes(2);
    expect(turn).toMatchObject({ status: 'completed' });
  });

  it('fails as before when every key is out of credit', async () => {
    const turn = queued();
    const { handler, credentials } = setup(turn, () => [outOfCredit], {
      keys: ['spent', 'also-spent'],
    });
    await run(handler, turn.id);
    expect(credentials.spent).toHaveBeenCalledTimes(2);
    expect(turn).toMatchObject({ status: 'failed', failure: 'usage_limit' });
    expect(credentials.worked).not.toHaveBeenCalled();
  });

  // What breaks this: a reply already on screen is said a second time from the start on the next key.
  it('ends the turn on a refusal after it wrote something, the key still marked for the next turn', async () => {
    const turn = queued();
    const { handler, context, credentials } = setup(
      turn,
      () => [{ type: 'text.done', text: 'Looking' }, outOfCredit],
      { keys: ['spent', 'fresh'] },
    );
    await run(handler, turn.id);
    expect(credentials.spent).toHaveBeenCalledTimes(1);
    expect(context.resolve).toHaveBeenCalledTimes(1);
    expect(turn).toMatchObject({ status: 'failed', failure: 'usage_limit' });
  });

  it('claims the turn, stores the reply, and ends completed with its usage', async () => {
    const turn = queued();
    const { handler, turns, messages, heard, summaries } = setup(turn, () => [
      { type: 'text.delta', text: 'Hello' },
      { type: 'text.done', text: 'Hello' },
      { type: 'usage', inputTokens: 12, outputTokens: 3 },
      { type: 'done', reason: 'completed' },
    ]);
    await run(handler, turn.id);
    expect(turns.claim).toHaveBeenCalledTimes(1);
    expect(messages.insert).toHaveBeenCalledWith(
      expect.objectContaining({ role: 'assistant', content: 'Hello', position: 1 }),
    );
    expect(turn).toMatchObject({ status: 'completed', inputTokens: 12, outputTokens: 3 });
    expect(turns.finish).toHaveBeenCalledWith(turn, expect.any(String));
    // Once it has ended, whether the conversation needs summarizing.
    expect(summaries.afterTurn).toHaveBeenCalledWith(turn, expect.any(String));
    // The block is kept until it is stored, and nothing of the turn once it reads as ended.
    expect(heard).toEqual(['turn', 'write 0 Hello', 'message', 'settle', 'forget', 'turn']);
  });

  // Regression: an "on it" after the call ran, or after its report, reads backwards.
  it('ends a turn with nothing left to say (a yes whose call already ran) without a word', async () => {
    const turn = queued();
    const engine = vi.fn(() => [{ type: 'text.done' as const, text: 'On it.' }]);
    const { handler, messages, summaries } = setup(turn, engine, { nothingToSay: true });
    await run(handler, turn.id);
    expect(engine).not.toHaveBeenCalled();
    expect(messages.insert).not.toHaveBeenCalled();
    expect(turn).toMatchObject({ status: 'completed', endedAt: CALL_AT });
    expect(summaries.afterTurn).toHaveBeenCalledWith(turn, expect.any(String));
  });

  it('stores a tool call as an activity line whose step fills in when the call finishes', async () => {
    const turn = queued();
    const { handler, messages } = setup(turn, () => [
      {
        type: 'tool.started',
        callId: 'c1',
        name: 'web_search',
        input: { query: 'x' },
        result: { output: 'found' },
      },
      { type: 'text.done', text: 'Done' },
    ]);
    await run(handler, turn.id);
    expect(messages.insert).toHaveBeenCalledWith(expect.objectContaining({ role: 'activity' }));
    expect(messages.saveSteps).toHaveBeenCalledWith(
      expect.objectContaining({
        steps: [expect.objectContaining({ callId: 'c1', output: 'found', isError: false })],
      }),
    );
    expect(turn).toMatchObject({ status: 'completed' });
  });

  // Regression: the "on it" turn a yes opens took the person's message at a
  // refused call, and that message, its turn gone, was never acted on.
  it('hands no steering to a turn that cannot take a message, so the message waits for its own turn', async () => {
    const turn = queued();
    let delivered: unknown = 'not run';
    const { handler, turns } = setup(
      turn,
      (request) => {
        delivered = request.steering;
        return [{ type: 'text.done', text: 'On it.' }];
      },
      { takesSteers: false },
    );
    await run(handler, turn.id);
    expect(delivered).toBeUndefined();
    expect(turns.takeSteers).not.toHaveBeenCalled();
    expect(turn).toMatchObject({ status: 'completed' });
  });

  it('puts a steer its sender sent after the line of the call that carried it, and opens a new line after it', async () => {
    const turn = queued();
    const steerOf = (requestedByUserId: UserId | null) =>
      BotTurnEntity.queue({
        organizationId: turn.organizationId,
        botId: turn.botId,
        requestedByUserId: requestedByUserId ?? newId(),
        provider: 'glm',
        model: 'glm-5.3',
        effort: null,
        steer: true,
      });
    const mine = steerOf(turn.requestedByUserId);
    // Someone else's steer is not this turn's to take.
    const theirs = steerOf(null);
    const call = (callId: string) => ({
      type: 'tool.started' as const,
      callId,
      name: 'web_search',
      input: {},
      result: { output: 'found' },
    });
    let delivered: unknown;
    const { handler, messages, stream } = setup(
      turn,
      (request) => {
        delivered = request.steering;
        return [call('c1'), call('c2'), { type: 'text.done', text: 'Tokyo it is.' }];
      },
      { steers: [[mine, theirs], []] },
    );
    await run(handler, turn.id);

    expect(delivered).toBeDefined();
    expect(messages.placeSteer).toHaveBeenCalledTimes(1);
    expect(messages.placeSteer).toHaveBeenCalledWith(
      turn,
      { kind: 'steer', messageId: `message-of-${mine.id}`, position: 2 },
      expect.any(Date),
    );
    // c1's line at 1, the steer at 2, then c2's own line and the reply.
    const lines = vi
      .mocked(messages.insert)
      .mock.calls.map(([message]) => [message.role, message.position]);
    expect(lines).toEqual([
      ['activity', 1],
      ['activity', 3],
      ['assistant', 4],
    ]);
    expect(vi.mocked(stream.publish).mock.calls.map(([, event]) => event)).toContainEqual({
      type: 'message',
      turnId: turn.id,
      messageId: `message-of-${mine.id}`,
    });
    expect(turn).toMatchObject({ status: 'completed' });
  });

  it.each([
    ['the bot is busy', 'busy'],
    ['another worker has it', 'lost'],
  ] as const)('leaves the turn, and runs nothing, when %s', async (_, claim) => {
    const turn = queued();
    const script = vi.fn(() => [] as FakeScriptEvent[]);
    const { handler, turns, summaries } = setup(turn, script, { claim });
    await run(handler, turn.id);
    expect(script).not.toHaveBeenCalled();
    expect(turns.finish).not.toHaveBeenCalled();
    expect(summaries.afterTurn).not.toHaveBeenCalled();
  });

  it('fails a turn found running, rather than running it twice', async () => {
    const turn = queued('running');
    const script = vi.fn(() => [] as FakeScriptEvent[]);
    const { handler, turns } = setup(turn, script);
    await run(handler, turn.id);
    expect(script).not.toHaveBeenCalled();
    expect(turn).toMatchObject({ status: 'failed', endedAt: CALL_AT });
    expect(turn.error).toMatch(/interrupted/);
    expect(turns.finish).toHaveBeenCalledExactlyOnceWith(turn, expect.any(String));
  });

  it('fails with the engine’s reason', async () => {
    const turn = queued();
    const { handler } = setup(turn, () => [{ type: 'done', reason: 'failed', error: 'bad key' }]);
    await run(handler, turn.id);
    expect(turn).toMatchObject({ status: 'failed', error: 'bad key' });
  });

  // Regression: a bot failing for a reason nobody foresaw, with only the chat
  // to say so; or a provider's rate limit paging someone.
  it('reports a failure the engine could not name, as a warning grouped by provider', async () => {
    const turn = queued();
    const { handler, reporter } = setup(turn, () => [
      { type: 'done', reason: 'failed', error: 'stream ended early' },
    ]);
    await run(handler, turn.id);
    expect(reporter.reports).toHaveLength(1);
    expect(reporter.reports[0]?.error).toMatchObject({ message: 'stream ended early' });
    expect(reporter.reports[0]?.context).toMatchObject({
      level: 'warning',
      tags: { 'bot.turn_id': turn.id, 'bot.provider': turn.provider, 'bot.failure': 'other' },
      fingerprint: ['bot-turn-failed', turn.provider, 'other', 'warning'],
      workspaceId: turn.organizationId,
    });
  });

  it('does not report a failure with a kind, which is the provider’s or the person’s', async () => {
    const turn = queued();
    const { handler, reporter } = setup(turn, () => [
      { type: 'done', reason: 'failed', error: 'slow down', failure: 'rate_limit' },
    ]);
    await run(handler, turn.id);
    expect(turn).toMatchObject({ status: 'failed', failure: 'rate_limit' });
    expect(reporter.reports).toEqual([]);
  });

  it('fails with the catalog’s words when the provider key is gone', async () => {
    const turn = queued();
    const { handler, messages, reporter } = setup(turn, () => [], {
      resolve: new AppError(BotErrors.PROVIDER_KEY_MISSING),
    });
    await run(handler, turn.id);
    expect(turn).toMatchObject({ status: 'failed', error: "The bot's model provider has no key" });
    expect(messages.insert).not.toHaveBeenCalled();
    expect(reporter.reports).toEqual([]);
  });

  it('fails the turn, rather than leaving it running, when its message cannot be read', async () => {
    const turn = queued();
    const reset = new Error('connection reset');
    const { handler, turns, reporter } = setup(turn, () => [], { resolve: reset });
    await run(handler, turn.id);
    expect(turn).toMatchObject({
      status: 'failed',
      error: 'connection reset',
      endedAt: CALL_AT,
    });
    expect(turns.finish).toHaveBeenCalledWith(turn, expect.any(String));
    expect(reporter.reports).toEqual([
      { error: reset, context: expect.objectContaining({ level: 'error' }) },
    ]);
  });

  // Sentry OPPENHEIMER-API-6. What breaks this: the turn's row gone with its
  // bot read as a write of ours Postgres refused, reported as `storage`.
  it('stops a turn deleted under it, with its bot, without reporting it', async () => {
    const turn = queued();
    const { handler, messages, turns, reporter } = setup(turn, () => [
      { type: 'text.done', text: 'First' },
      { type: 'text.done', text: 'Second' },
      { type: 'done', reason: 'completed' },
    ]);
    messages.insert.mockRejectedValueOnce(new TurnGoneError(new Error('FK_bot_message_turn')));
    await run(handler, turn.id);
    expect(messages.insert).toHaveBeenCalledTimes(1);
    expect(turn.status).toBe('failed');
    expect(turn.failure).not.toBe('storage');
    expect(turns.finish).toHaveBeenCalledWith(turn, expect.any(String));
    expect(reporter.reports).toEqual([]);
  });

  it('still reports any other write Postgres refuses as a storage failure', async () => {
    const turn = queued();
    const { handler, messages, reporter } = setup(turn, () => [
      { type: 'text.done', text: 'First' },
      { type: 'done', reason: 'completed' },
    ]);
    messages.insert.mockRejectedValueOnce(new Error('connection reset'));
    await run(handler, turn.id);
    expect(turn).toMatchObject({ status: 'failed', failure: 'storage' });
    expect(reporter.reports).toEqual([
      {
        error: expect.objectContaining({ name: 'TurnStorageError' }),
        context: expect.objectContaining({ level: 'error' }),
      },
    ]);
  });

  it('aborts the engine when Stop is pressed, and ends cancelled', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const turn = queued();
      const { handler } = setup(
        turn,
        (request) =>
          (async function* () {
            await new Promise<void>((resolve) =>
              request.signal.addEventListener('abort', () => resolve()),
            );
            yield { type: 'done', reason: 'cancelled' } as FakeScriptEvent;
          })(),
        { cancel: true },
      );
      const done = run(handler, turn.id);
      await vi.advanceTimersByTimeAsync(1_000);
      await done;
      expect(turn).toMatchObject({ status: 'cancelled', error: null });
    } finally {
      vi.useRealTimers();
    }
  });

  it('does nothing for a turn that is gone or already ended', async () => {
    const ended = queued();
    ended.end('cancelled', new Date());
    for (const turn of [null, ended]) {
      const { handler, turns } = setup(turn, () => []);
      await run(handler, turn?.id ?? randomUUID());
      expect(turns.claim).not.toHaveBeenCalled();
      expect(turns.finish).not.toHaveBeenCalled();
    }
  });
});
