/**
 * The checks of a task a bot handed a session: the session read again as the
 * owner; the bot woken once, keyed by the task, when it is stuck short of every
 * state that wakes it, and once per check for a look at a task still running;
 * the next check staged while the task is live; and the subscription left as it
 * was so the task's end still wakes the bot. The decision table is
 * `bot-subscription.policy.spec.ts`.
 */
import type { QueryBus } from '@nestjs/cqrs';
import { emptyScope } from '@oppenheimer/backend-authz';
import { AppError } from '@oppenheimer/backend-core';
import type { BotEntity } from '../../../../bots/domain/bot.entity';
import { SessionErrors } from '../../../../sessions/domain/sessions.errors';
import type { WorkSessionEntity } from '../../../../sessions/domain/work-session.entity';
import type { BotModelAccessResolver } from '../../../application/bot-model-access.resolver';
import type { BotOwnerScopeResolver } from '../../../application/bot-owner-scope.resolver';
import { BotSubscriptionSubjectResolver } from '../../../application/bot-subscription-subject.resolver';
import { BotSubscriptionMapper } from '../../../bot-subscription.mapper';
import type { BotSubscriptionRepositoryPort } from '../../../database/bot-subscription.repository.port';
import type { BotTurnRepositoryPort } from '../../../database/bot-turn.repository.port';
import { activityMarkOf, type LookState } from '../../../domain/bot-session-look.policy';
import { BotSubscriptionEntity } from '../../../domain/bot-subscription.entity';
import type { BotStallChecksPort } from '../../../infrastructure/bot-stall-checks.port';
import type { BotStreamPort } from '../../../infrastructure/bot-stream.port';
import { CheckStalledSessionCommand } from '../check-stalled-session.command';
import { CheckStalledSessionCommandHandler } from '../check-stalled-session.command-handler';

const owner = emptyScope('owner-1', 'org-1');

function subscription(): BotSubscriptionEntity {
  return BotSubscriptionEntity.create({
    id: 'sub-1',
    props: {
      organizationId: 'org-1',
      botId: 'bot-1',
      resourceKind: 'session',
      resourceId: 'session-1',
      originTurnId: 'turn-0',
      purpose: null,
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
    },
  });
}

function session(state: string, observedWorking: boolean) {
  return {
    id: 'session-1',
    name: 'Bot ordering',
    isResolved: false,
    place: 'host',
    latestTurn: {
      seq: 1,
      state,
      observedWorking,
      drive: 'interactive',
      prompt: 'Make bots reorderable',
      result: null,
      failureDetail: null,
    },
  } as unknown as WorkSessionEntity;
}

function setup(options: {
  stored?: BotSubscriptionEntity | null;
  read?: WorkSessionEntity | Error;
  queued?: 'staged' | 'existing';
  check?: number;
  look?: LookState | null;
}) {
  const stored = options.stored === undefined ? subscription() : options.stored;
  const subscriptions = {
    findForWake: vi.fn<BotSubscriptionRepositoryPort['findForWake']>(async () => stored),
    recordWake: vi.fn<BotSubscriptionRepositoryPort['recordWake']>(async () => true),
    end: vi.fn<BotSubscriptionRepositoryPort['end']>(async () => true),
  } satisfies Partial<BotSubscriptionRepositoryPort>;
  const turns = {
    enqueueOnce: vi.fn<BotTurnRepositoryPort['enqueueOnce']>(async (turn) => ({
      outcome: options.queued ?? 'staged',
      turnId: turn.id,
    })),
  } satisfies Partial<BotTurnRepositoryPort>;
  const stream = { publish: vi.fn<BotStreamPort['publish']>(async () => undefined) };
  const checks = { schedule: vi.fn<BotStallChecksPort['schedule']>(async () => undefined) };
  const bot = {
    id: 'bot-1',
    createdByUserId: 'owner-1',
    provider: 'anthropic',
    model: 'claude-sonnet-5-5',
    effort: null,
  };
  const access = {
    findBot: vi.fn<BotModelAccessResolver['findBot']>(async () => bot as unknown as BotEntity),
  };
  const owners = { resolve: vi.fn(async () => owner) };
  const queries = {
    execute: vi.fn(async () => {
      const read = options.read ?? session('queued', false);
      if (read instanceof Error) throw read;
      return read;
    }),
  };
  const handler = new CheckStalledSessionCommandHandler(
    subscriptions as unknown as BotSubscriptionRepositoryPort,
    turns as unknown as BotTurnRepositoryPort,
    stream,
    new BotSubscriptionSubjectResolver(
      access as unknown as BotModelAccessResolver,
      owners as unknown as BotOwnerScopeResolver,
      queries as unknown as QueryBus,
    ),
    new BotSubscriptionMapper(),
    checks,
  );
  const run = () =>
    handler.execute(
      new CheckStalledSessionCommand({
        subscriptionId: 'sub-1',
        turn: 1,
        check: options.check ?? 1,
        look: options.look ?? null,
      }),
    );
  return { subscriptions, turns, stream, queries, checks, run };
}

describe('CheckStalledSessionCommandHandler', () => {
  it('wakes the bot once, keyed by the task, when the task it handed off never started', async () => {
    const { turns, stream, subscriptions, run } = setup({});
    await run();
    const [turn, opening] = turns.enqueueOnce.mock.calls[0];
    expect(turn).toMatchObject({
      origin: 'subscription',
      lane: 'background',
      sourceKey: 'subscription:sub-1:1:stalled',
    });
    expect(opening.event).toMatchObject({ kind: 'session', state: 'stalled', turn: 1 });
    expect(opening.content).toContain('looks stuck: it has not started');
    expect(stream.publish).toHaveBeenCalledTimes(1);
    // The task's own end still wakes the bot: the check records nothing.
    expect(subscriptions.recordWake).not.toHaveBeenCalled();
    expect(subscriptions.end).not.toHaveBeenCalled();
  });

  it('wakes the bot when the agent started and was never seen working', async () => {
    const { turns, run } = setup({ read: session('in_progress', false) });
    await run();
    expect(turns.enqueueOnce.mock.calls[0][1].content).toContain(
      'its agent has not been seen working',
    );
  });

  // What breaks this: a bot that hands work off and only hears back when it
  // ends, so an agent gone idle or off track sits unseen until the person asks.
  it('wakes the bot for a look at a task that moved, and stages the next look 10 minutes on', async () => {
    const handedOffAt = Date.now() - 15 * 60_000;
    const look = { seen: 'before', since: handedOffAt, step: 0, handedOffAt };
    const { turns, checks, subscriptions, run } = setup({
      read: session('in_progress', true),
      check: 2,
      look,
    });
    await run();
    const [turn, opening] = turns.enqueueOnce.mock.calls[0];
    expect(turn.sourceKey).toMatch(/^subscription:sub-1:1:progress:seen-[0-9a-f]{16}$/);
    expect(opening.event).toMatchObject({ kind: 'session', state: 'progress', turn: 1 });
    expect(opening.content).toContain(
      'is still running, about 15 minutes after you started following it',
    );
    const [next, at] = checks.schedule.mock.calls[0];
    expect(next).toMatchObject({ subscriptionId: 'sub-1', turn: 1, check: 3 });
    expect(next.look).toMatchObject({ step: 0, handedOffAt });
    expect(at.getTime() - Date.now()).toBeGreaterThan(9 * 60_000);
    expect(subscriptions.recordWake).not.toHaveBeenCalled();
  });

  // What breaks this: two chains of looks on one task (a second follow, a
  // watch) each waking the bot for the same change.
  it('keys a look by what it saw, so two chains wake the bot once for one change', async () => {
    const at = Date.now() - 15 * 60_000;
    const keys: string[] = [];
    for (const check of [2, 5]) {
      const look = { seen: 'before', since: at, step: 0, handedOffAt: at };
      const { turns, run } = setup({ read: session('in_progress', true), check, look });
      await run();
      keys.push(turns.enqueueOnce.mock.calls[0][0].sourceKey as string);
    }
    expect(keys[0]).toBe(keys[1]);
  });

  // What breaks this: a look that spends a turn on a session where nothing
  // moved (#1342: no look without new activity, zero tokens).
  it('runs no turn when nothing moved, and looks again a gap further on', async () => {
    const read = session('in_progress', true);
    const now = Date.now();
    const look = { seen: activityMarkOf(read), since: now, step: 1, handedOffAt: now };
    const { turns, checks, run } = setup({ read, check: 3, look });
    await run();
    expect(turns.enqueueOnce).not.toHaveBeenCalled();
    const [next, at] = checks.schedule.mock.calls[0];
    expect(next.look).toMatchObject({ step: 2, since: now });
    expect(Math.round((at.getTime() - Date.now()) / 60_000)).toBe(40);
  });

  // What breaks this: looks forever on a session left quiet, or a person
  // never told it went quiet.
  it('wakes the bot once after a day with nothing new, and looks no more', async () => {
    const read = session('in_progress', true);
    const dayAgo = Date.now() - 24 * 60 * 60_000;
    const look = { seen: activityMarkOf(read), since: dayAgo, step: 3, handedOffAt: dayAgo };
    const { turns, checks, run } = setup({ read, check: 20, look });
    await run();
    const [turn, opening] = turns.enqueueOnce.mock.calls[0];
    expect(turn.sourceKey).toBe('subscription:sub-1:1:quiet-day');
    expect(opening.content).toContain('has shown nothing new for 24 hours');
    expect(checks.schedule).not.toHaveBeenCalled();
  });

  it('stops checking once the task is over', async () => {
    const ended = setup({ read: session('completed', true) });
    await ended.run();
    expect(ended.turns.enqueueOnce).not.toHaveBeenCalled();
    expect(ended.checks.schedule).not.toHaveBeenCalled();
  });

  // What breaks this: a look a bot asked for with `check_in_minutes`, still
  // queued when the field was cut, never kept, or starting a chain of its own.
  it('keeps a look queued for a time the bot asked for, once, and stages nothing after', async () => {
    const check = 29_000_000;
    const { turns, checks, run } = setup({ read: session('in_progress', true), check });
    await run();
    const [turn] = turns.enqueueOnce.mock.calls[0];
    expect(turn.sourceKey).toBe(`subscription:sub-1:1:progress:${check}`);
    expect(checks.schedule).not.toHaveBeenCalled();
  });

  // What breaks this: the person told twice that the agent waits on them.
  it('looks again later, without a wake, at a task waiting on a person', async () => {
    const { turns, checks, run } = setup({ read: session('requires_action', true) });
    await run();
    expect(turns.enqueueOnce).not.toHaveBeenCalled();
    expect(checks.schedule).toHaveBeenCalledTimes(1);
  });

  it('publishes nothing when a retried job finds its wake already queued', async () => {
    const { stream, run } = setup({ queued: 'existing' });
    await run();
    expect(stream.publish).not.toHaveBeenCalled();
  });

  it('stays silent, ending nothing, for a subscription gone or a session the owner cannot read', async () => {
    const gone = setup({ stored: null });
    await gone.run();
    expect(gone.queries.execute).not.toHaveBeenCalled();
    expect(gone.turns.enqueueOnce).not.toHaveBeenCalled();

    const refused = setup({ read: new AppError(SessionErrors.NOT_FOUND) });
    await refused.run();
    expect(refused.turns.enqueueOnce).not.toHaveBeenCalled();
    expect(refused.subscriptions.end).not.toHaveBeenCalled();
  });

  it('throws on a fault reading the session, for the queue to retry', async () => {
    const { turns, run } = setup({ read: new Error('connection reset') });
    await expect(run()).rejects.toThrow('connection reset');
    expect(turns.enqueueOnce).not.toHaveBeenCalled();
  });
});
