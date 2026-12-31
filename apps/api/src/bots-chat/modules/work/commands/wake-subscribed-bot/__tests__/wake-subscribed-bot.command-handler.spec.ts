import { emptyScope } from '@oppenheimer/backend-authz';
import { AppError } from '@oppenheimer/backend-core';
import { Option } from 'oxide.ts';
import { testId } from '../../../../../../__tests__/ids.spec-support';
import { queryBusFake } from '../../../../../../__tests__/nest-fakes.spec-support';
import { watchUnexpectedCalls } from '../../../../../../__tests__/port-fake.spec-support';
import { storedBot } from '../../../../../../bots/__tests__/stored-bot.spec-support';
import type { BotEntity } from '../../../../../../bots/domain/bot.entity';
import { SessionErrors } from '../../../../../../sessions/domain/sessions.errors';
import type { TurnState } from '../../../../../../sessions/domain/transcript/session-turn.policy';
import type { WorkSessionEntity } from '../../../../../../sessions/domain/work-session.entity';
import { FindSessionQuery } from '../../../../../../sessions/queries/find-session/find-session.query';
import {
  botFinderFake,
  botStreamFake,
  botTurnRepositoryFake,
} from '../../../../../__tests__/bot-chat-ports.spec-support';
import { sessionOf, sessionTurnOf } from '../../../../../__tests__/bot-entities.spec-support';
import { botOwnerScopeResolverFake } from '../../../../../__tests__/bots-chat-collaborators.spec-support';
import { BotWakeTurnsResolver } from '../../../../../application/turns/bot-wake-turns.resolver';
import { botSessionWatchResolverFake } from '../../../__tests__/work-collaborators.spec-support';
import { botSubscriptionRepositoryFake } from '../../../__tests__/work-ports.spec-support';
import { BotSessionWakeResolver } from '../../../application/sessions/bot-session-wake.resolver';
import { BotSubscriptionSubjectResolver } from '../../../application/subscriptions/bot-subscription-subject.resolver';
import {
  BotSubscriptionEntity,
  type BotSubscriptionProps,
} from '../../../domain/subscriptions/bot-subscription.entity';
import { BOT_SUBSCRIPTION_WAKE_LIMIT } from '../../../domain/subscriptions/bot-subscription.policy';
import { WakeSubscribedBotCommand } from '../wake-subscribed-bot.command';
import { WakeSubscribedBotCommandHandler } from '../wake-subscribed-bot.command-handler';

/**
 * A session a bot follows moved, and the bot is woken at most once for it: the
 * session read again as the owner, a turn queued under a key the same news
 * always gives, the wake recorded after it, and a subscription that has nothing
 * left to follow, or whose owner can no longer read the session, ended without
 * a wake. The decision table is `bot-subscription.policy.spec.ts`; that a
 * duplicate key queues one turn in Postgres is the integration suite's.
 */

const owner = emptyScope(testId('owner-1'), testId('org-1'));
const watched = watchUnexpectedCalls();

function subscription(overrides: Partial<BotSubscriptionProps> = {}): BotSubscriptionEntity {
  return BotSubscriptionEntity.create({
    id: 'sub-1',
    props: {
      organizationId: testId('org-1'),
      botId: testId('bot-1'),
      resourceKind: 'session',
      resourceId: 'session-1',
      pullRequest: null,
      originTurnId: 'turn-0',
      purpose: 'research Cursor skills',
      until: 'task',
      watchedTurn: 1,
      credentialScopes: null,
      timeZone: 'Europe/Madrid',
      lastTurn: null,
      lastState: null,
      wakes: 0,
      terminalWatch: null,
      matches: 0,
      taskEvents: null,
      version: 1,
      ...overrides,
    },
  });
}

/** The followed session, its latest task in `state`. */
function session(
  state: TurnState,
  overrides: { isResolved?: boolean; seq?: number } = {},
): WorkSessionEntity {
  return sessionOf({
    name: 'Cursor skills research',
    state: overrides.isResolved ? 'resolved' : 'open',
    latestTurn: {
      ...sessionTurnOf(overrides.seq ?? 1, state),
      prompt: 'Find the skills',
      result: state === 'completed' ? 'Found 12' : null,
    },
  });
}

function setup(options: {
  stored?: BotSubscriptionEntity | null;
  read?: WorkSessionEntity | Error;
  owner?: typeof owner | null;
  bot?: BotEntity | null;
  queued?: 'staged' | 'waiting' | 'existing' | 'missing';
}) {
  const stored = options.stored === undefined ? subscription() : options.stored;
  const subscriptions = watched(
    botSubscriptionRepositoryFake({
      findForWake: async () => Option(stored),
      recordWake: async () => true,
      end: async () => true,
    }),
  );
  const turns = watched(
    botTurnRepositoryFake({
      enqueueOnce: async (turn) => ({ outcome: options.queued ?? 'staged', turnId: turn.id }),
    }),
  );
  const stream = watched(botStreamFake({ publish: async () => undefined }));
  const bot = options.bot === undefined ? storedBot() : options.bot;
  const owners = {
    resolve: vi.fn(async () => (options.owner === undefined ? owner : options.owner)),
  };
  const queries = {
    execute: vi.fn(async (query: unknown) => {
      expect(query).toBeInstanceOf(FindSessionQuery);
      const read = options.read ?? session('completed');
      if (read instanceof Error) throw read;
      return read;
    }),
  };
  const watches = { release: vi.fn(async () => undefined) };
  const handler = new WakeSubscribedBotCommandHandler(
    subscriptions,
    new BotSubscriptionSubjectResolver(
      botFinderFake({ findBot: async () => bot }),
      botOwnerScopeResolverFake(owners),
      queryBusFake(queries.execute),
    ),
    new BotSessionWakeResolver(
      subscriptions,
      new BotWakeTurnsResolver(turns, stream),
      botSessionWatchResolverFake(watches),
    ),
  );
  const run = () => handler.execute(new WakeSubscribedBotCommand({ subscriptionId: 'sub-1' }));
  return { subscriptions, turns, stream, queries, owners, watches, run };
}

describe('WakeSubscribedBotCommandHandler', () => {
  it('reads the session as the owner and queues one turn of the bot, keyed by the task and its state', async () => {
    const { turns, stream, queries, subscriptions, run } = setup({});
    await run();
    expect(queries.execute.mock.calls[0][0]).toMatchObject({
      scope: owner,
      sessionId: 'session-1',
    });
    const [turn, opening] = turns.enqueueOnce.mock.calls[0];
    expect(turn).toMatchObject({
      botId: 'bot-1',
      requestedByUserId: 'owner-1',
      origin: 'subscription',
      lane: 'background',
      sourceKey: 'subscription:sub-1:1:completed',
      timeZone: 'Europe/Madrid',
    });
    expect(opening.event).toMatchObject({ kind: 'session', state: 'completed', turn: 1 });
    expect(stream.publish).toHaveBeenCalledWith('bot-1', {
      type: 'turn',
      turnId: turn.id,
      status: 'queued',
    });
    // The task it followed ended: the subscription goes with this wake.
    expect(subscriptions.end).toHaveBeenCalledTimes(1);
    expect(subscriptions.recordWake).not.toHaveBeenCalled();
  });

  // What breaks this: a redelivered event telling the person twice. The
  // queue answers the turn it already holds, and nothing is published again.
  it('queues nothing new and publishes nothing when the same news is delivered again', async () => {
    const { stream, subscriptions, run } = setup({ queued: 'existing' });
    await run();
    expect(stream.publish).not.toHaveBeenCalled();
    expect(subscriptions.end).toHaveBeenCalledTimes(1);
  });

  it('records a wake for input needed and keeps following the task', async () => {
    const { subscriptions, turns, run } = setup({ read: session('requires_action') });
    await run();
    expect(turns.enqueueOnce.mock.calls[0][0].sourceKey).toBe(
      'subscription:sub-1:1:requires_action',
    );
    const recorded = subscriptions.recordWake.mock.calls[0][0];
    expect(recorded).toMatchObject({ lastTurn: 1, lastState: 'requires_action', wakes: 1 });
    expect(subscriptions.end).not.toHaveBeenCalled();
  });

  // What breaks this: an event delivered late, after the task already
  // ended, waking the bot for an input the agent no longer waits on.
  it('wakes for the state the session is in now, not the one the event announced', async () => {
    const stale = subscription({ lastTurn: 1, lastState: 'requires_action', wakes: 1 });
    const { turns, run } = setup({ stored: stale, read: session('completed') });
    await run();
    expect(turns.enqueueOnce.mock.calls[0][0].sourceKey).toBe('subscription:sub-1:1:completed');

    const told = subscription({ lastTurn: 1, lastState: 'requires_action', wakes: 1 });
    const again = setup({ stored: told, read: session('requires_action') });
    await again.run();
    expect(again.turns.enqueueOnce).not.toHaveBeenCalled();
    expect(again.subscriptions.recordWake).not.toHaveBeenCalled();
  });

  it('does nothing while the agent is still working', async () => {
    const { turns, subscriptions, run } = setup({ read: session('in_progress') });
    await run();
    expect(turns.enqueueOnce).not.toHaveBeenCalled();
    expect(subscriptions.end).not.toHaveBeenCalled();
  });

  it('does nothing for a subscription already ended', async () => {
    const { queries, turns, run } = setup({ stored: null });
    await run();
    expect(queries.execute).not.toHaveBeenCalled();
    expect(turns.enqueueOnce).not.toHaveBeenCalled();
  });

  // What breaks this: a bot reading a session its owner was removed from,
  // because the event, not the owner's access, decided the wake.
  it('ends without a wake when the owner can no longer read the session, or has left', async () => {
    const refused = setup({ read: new AppError(SessionErrors.NOT_FOUND) });
    await refused.run();
    expect(refused.turns.enqueueOnce).not.toHaveBeenCalled();
    expect(refused.subscriptions.end).toHaveBeenCalledTimes(1);

    const left = setup({ owner: null });
    await left.run();
    expect(left.queries.execute).not.toHaveBeenCalled();
    expect(left.turns.enqueueOnce).not.toHaveBeenCalled();
    expect(left.subscriptions.end).toHaveBeenCalledTimes(1);

    const gone = setup({ bot: null });
    await gone.run();
    expect(gone.turns.enqueueOnce).not.toHaveBeenCalled();
    expect(gone.subscriptions.end).toHaveBeenCalledTimes(1);
  });

  // What breaks this: a database blip read as "the owner lost access", which
  // would end the subscription for good.
  it('throws on a fault reading the session, ending nothing, for the outbox to retry', async () => {
    const { subscriptions, turns, run } = setup({ read: new Error('connection reset') });
    await expect(run()).rejects.toThrow('connection reset');
    expect(subscriptions.end).not.toHaveBeenCalled();
    expect(turns.enqueueOnce).not.toHaveBeenCalled();
  });

  it('ends at the wake limit, and when the session closed with nothing new to tell', async () => {
    const spent = setup({
      stored: subscription({
        until: 'closed',
        watchedTurn: null,
        wakes: BOT_SUBSCRIPTION_WAKE_LIMIT,
      }),
      read: session('completed', { seq: 9 }),
    });
    await spent.run();
    expect(spent.turns.enqueueOnce).not.toHaveBeenCalled();
    expect(spent.subscriptions.end).toHaveBeenCalledTimes(1);

    const closed = setup({
      stored: subscription({ lastTurn: 1, lastState: 'completed', wakes: 1 }),
      read: session('completed', { isResolved: true }),
    });
    await closed.run();
    expect(closed.turns.enqueueOnce).not.toHaveBeenCalled();
    expect(closed.subscriptions.end).toHaveBeenCalledTimes(1);
  });
});
