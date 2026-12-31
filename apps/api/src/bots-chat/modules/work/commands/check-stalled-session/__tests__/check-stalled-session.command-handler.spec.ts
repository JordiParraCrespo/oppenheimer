import { emptyScope } from '@oppenheimer/backend-authz';
import { AppError, Duration, FakeClock, Time } from '@oppenheimer/backend-core';
import type { SessionPlace } from '@oppenheimer/shared';
import { Option } from 'oxide.ts';
import { testId } from '../../../../../../__tests__/ids.spec-support';
import { queryBusFake } from '../../../../../../__tests__/nest-fakes.spec-support';
import { watchUnexpectedCalls } from '../../../../../../__tests__/port-fake.spec-support';
import { storedBot } from '../../../../../../bots/__tests__/stored-bot.spec-support';
import { SessionErrors } from '../../../../../../sessions/domain/sessions.errors';
import type {
  SessionTurnFold,
  TurnState,
} from '../../../../../../sessions/domain/transcript/session-turn.policy';
import type { WorkSessionEntity } from '../../../../../../sessions/domain/work-session.entity';
import {
  botFinderFake,
  botStreamFake,
  botTurnRepositoryFake,
} from '../../../../../__tests__/bot-chat-ports.spec-support';
import { sessionOf, sessionTurnOf } from '../../../../../__tests__/bot-entities.spec-support';
import { botOwnerScopeResolverFake } from '../../../../../__tests__/bots-chat-collaborators.spec-support';
import { CALL_AT, CALL_CLOCK } from '../../../../../__tests__/call-clock.spec-support';
import { BotWakeTurnsResolver } from '../../../../../application/turns/bot-wake-turns.resolver';
import { botSubscriptionRepositoryFake } from '../../../__tests__/work-ports.spec-support';
import { BotSubscriptionSubjectResolver } from '../../../application/subscriptions/bot-subscription-subject.resolver';
import { activityMarkOf, type LookState } from '../../../domain/sessions/bot-session-look.policy';
import { BotSubscriptionEntity } from '../../../domain/subscriptions/bot-subscription.entity';
import type { BotStallChecksPort } from '../../../infrastructure/bot-stall-checks.port';
import { CheckStalledSessionCommand } from '../check-stalled-session.command';
import { CheckStalledSessionCommandHandler } from '../check-stalled-session.command-handler';

/**
 * The checks of a task a bot handed a session: the session read again as the
 * owner; the bot woken once, keyed by the task, when it is stuck short of every
 * state that wakes it, and once per check for a look at a task still running;
 * the next check staged while the task is live; and the subscription left as it
 * was so the task's end still wakes the bot. The decision table is
 * `bot-subscription.policy.spec.ts`.
 */

const owner = emptyScope(testId('owner-1'), testId('org-1'));
const watched = watchUnexpectedCalls();

const minutesAfterCall = (at: Date) => Time.fromDate(at).since(Time.fromDate(CALL_AT)).toMinutes();

function subscription(): BotSubscriptionEntity {
  return BotSubscriptionEntity.create({
    id: 'sub-1',
    props: {
      organizationId: testId('org-1'),
      botId: testId('bot-1'),
      resourceKind: 'session',
      resourceId: 'session-1',
      pullRequest: null,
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

/** The bot's task in its session, in `state`. */
function session(
  state: TurnState,
  observedWorking: boolean,
  place: SessionPlace = 'worktree',
  drive: SessionTurnFold['drive'] = 'interactive',
): WorkSessionEntity {
  return sessionOf({
    name: 'Bot ordering',
    place,
    latestTurn: {
      ...sessionTurnOf(1, state),
      prompt: 'Make bots reorderable',
      observedWorking,
      drive,
    },
  });
}

function setup(options: {
  stored?: BotSubscriptionEntity | null;
  read?: WorkSessionEntity | Error;
  queued?: 'staged' | 'existing';
  check?: number;
  look?: LookState | null;
  clock?: FakeClock;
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
  const checks = { schedule: vi.fn<BotStallChecksPort['schedule']>(async () => undefined) };
  const owners = { resolve: vi.fn(async () => owner) };
  const queries = {
    execute: vi.fn(async () => {
      const read = options.read ?? session('queued', false);
      if (read instanceof Error) throw read;
      return read;
    }),
  };
  const handler = new CheckStalledSessionCommandHandler(
    subscriptions,
    new BotWakeTurnsResolver(turns, stream),
    new BotSubscriptionSubjectResolver(
      botFinderFake({ findBot: async () => storedBot() }),
      botOwnerScopeResolverFake(owners),
      queryBusFake(queries.execute),
    ),
    checks,
    options.clock ?? CALL_CLOCK,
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

  // What breaks this: an agent left at a folder-trust or sign-in prompt told
  // to the bot as work on its way, or told again at every later check.
  it.each<SessionPlace>(['worktree', 'folder'])(
    'wakes the bot once when the agent of a %s session was never seen working',
    async (place) => {
      const read = session('in_progress', false, place);
      const first = setup({ read });
      await first.run();
      const [turn, opening] = first.turns.enqueueOnce.mock.calls[0];
      expect(turn.sourceKey).toBe('subscription:sub-1:1:stalled');
      expect(opening.event).toMatchObject({ kind: 'session', state: 'stalled', turn: 1 });
      expect(opening.content).toContain('its agent has not been seen working 5 minutes after');
      expect(first.stream.publish).toHaveBeenCalledTimes(1);
      expect(first.subscriptions.recordWake).not.toHaveBeenCalled();
      const [next, at] = first.checks.schedule.mock.calls[0];
      expect(next).toMatchObject({ turn: 1, check: 2 });
      expect(Math.round(minutesAfterCall(at))).toBe(10);

      const later = setup({ read, check: next.check, look: next.look, queued: 'existing' });
      await later.run();
      expect(later.turns.enqueueOnce.mock.calls[0][0].sourceKey).toBe(turn.sourceKey);
      expect(later.stream.publish).not.toHaveBeenCalled();
      expect(later.checks.schedule).toHaveBeenCalledTimes(1);
    },
  );

  // What breaks this: a turn that reports its own progress, or an agent
  // already seen working, told to the person as stuck.
  it.each<[string, WorkSessionEntity]>([
    ['a cloud session', session('in_progress', false, 'cloud')],
    ['a headless turn', session('in_progress', false, 'worktree', 'headless')],
    ['an agent seen working in a worktree', session('in_progress', true, 'worktree')],
    ['an agent seen working in a folder', session('in_progress', true, 'folder')],
  ])('gives %s a look, never a stall', async (_, read) => {
    const { turns, run } = setup({ read });
    await run();
    expect(turns.enqueueOnce).toHaveBeenCalledTimes(1);
    expect(turns.enqueueOnce.mock.calls[0][1].event).toMatchObject({ state: 'progress' });
  });

  // What breaks this: a bot that hands work off and only hears back when it
  // ends, so an agent gone idle or off track sits unseen until the person asks.
  it('wakes the bot for a look at a task that moved, and stages the next look 10 minutes on', async () => {
    const handedOffAt = Time.fromDate(CALL_AT).subtract(Duration.minutes(15)).toEpochMilliseconds();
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
    expect(minutesAfterCall(at)).toBeGreaterThan(9);
    expect(subscriptions.recordWake).not.toHaveBeenCalled();
  });

  describe('how long the task has run', () => {
    const NOW = Date.parse('2026-12-23T12:00:00.000Z');
    const now = Time.fromEpochMilliseconds(NOW);
    const ago = (span: Duration) => now.subtract(span).toEpochMilliseconds();

    const clock = new FakeClock(now);

    // What breaks this: the minutes floored, read in another unit, a hand-off
    // at the epoch taken for none, or a clock set back since the hand-off
    // telling the bot of a task that has run for minus three minutes.
    it.each([
      [
        'rounds down under half a minute',
        ago(Duration.minutes(15).plus(Duration.milliseconds(29_999))),
        15,
      ],
      ['rounds up from half a minute', ago(Duration.minutes(15).plus(Duration.seconds(30))), 16],
      ['is zero at the hand-off', NOW, 0],
      ['counts from a hand-off at the epoch', 0, Duration.milliseconds(NOW).toMinutes()],
      [
        'is zero when the clock was set back since',
        now.add(Duration.minutes(3)).toEpochMilliseconds(),
        0,
      ],
    ])('%s', async (_, handedOffAt, minutes) => {
      const look = { seen: 'before', since: handedOffAt, step: 0, handedOffAt };
      const { turns, checks, run } = setup({
        read: session('in_progress', true),
        check: 2,
        look,
        clock,
      });
      await run();
      expect(turns.enqueueOnce.mock.calls[0][1].content).toContain(
        `is still running, about ${minutes} minutes after you started following it`,
      );
      // The job carries its instants as the epoch milliseconds a queued one already holds.
      const [next, at] = checks.schedule.mock.calls[0];
      expect(next.look).toMatchObject({ since: NOW, step: 0, handedOffAt });
      expect(at).toEqual(now.add(Duration.minutes(10)).toDate());
    });
  });

  // What breaks this: two chains of looks on one task (a second follow, a
  // watch) each waking the bot for the same change.
  it('keys a look by what it saw, so two chains wake the bot once for one change', async () => {
    const at = Time.fromDate(CALL_AT).subtract(Duration.minutes(15)).toEpochMilliseconds();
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
    const now = CALL_AT.getTime();
    const look = { seen: activityMarkOf(read), since: now, step: 1, handedOffAt: now };
    const { turns, checks, run } = setup({ read, check: 3, look });
    await run();
    expect(turns.enqueueOnce).not.toHaveBeenCalled();
    const [next, at] = checks.schedule.mock.calls[0];
    expect(next.look).toMatchObject({ step: 2, since: now });
    expect(Math.round(minutesAfterCall(at))).toBe(40);
  });

  // What breaks this: looks forever on a session left quiet, or a person
  // never told it went quiet.
  it('wakes the bot once after a day with nothing new, and looks no more', async () => {
    const read = session('in_progress', true);
    const dayAgo = Time.fromDate(CALL_AT).subtract(Duration.days(1)).toEpochMilliseconds();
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
