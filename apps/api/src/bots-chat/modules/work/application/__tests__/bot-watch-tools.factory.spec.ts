import type { SessionId } from '@oppenheimer/shared';
import { testId } from '../../../../../__tests__/ids.spec-support';

/**
 * The tools a bot follows sessions with: a watch stored for the turn that
 * asked, with its scopes and zone, as the owner may read the session; none of
 * them asks; unwatch and list touch only the bot's own subscriptions; and a
 * task the bot hands off owed its stall check. The upsert itself is the
 * integration suite's.
 */

import { emptyScope } from '@oppenheimer/backend-authz';
import { AppError, Duration, Time } from '@oppenheimer/backend-core';
import { commandBusFake, queryBusFake } from '../../../../../__tests__/nest-fakes.spec-support';
import { UnwatchSessionTerminalCommand } from '../../../../../sessions/commands/unwatch-session-terminal/unwatch-session-terminal.command';
import { WatchSessionTerminalCommand } from '../../../../../sessions/commands/watch-session-terminal/watch-session-terminal.command';
import { SessionErrors } from '../../../../../sessions/domain/sessions.errors';
import type { TurnState } from '../../../../../sessions/domain/transcript/session-turn.policy';
import type { WorkSessionEntity } from '../../../../../sessions/domain/work-session.entity';
import { FindSessionQuery } from '../../../../../sessions/queries/find-session/find-session.query';
import {
  sessionOf,
  sessionTurnOf,
  subscriptionOf,
} from '../../../../__tests__/bot-entities.spec-support';
import { CALL_AT, CALL_CLOCK } from '../../../../__tests__/call-clock.spec-support';
import type { BotApprovalRequesterPort } from '../../../../application/approvals/bot-approval-requester.port';
import type { BotToolContext } from '../../../../application/tools/bot-tool.factory';
import { NO_PERMISSIONS } from '../../../../domain/approvals/bot-tool-permission.policy';
import { BotTurnBudget } from '../../../../domain/turns/bot-turn-budget.policy';
import { botSubscriptionRepositoryFake } from '../../__tests__/work-ports.spec-support';
import { WakeSubscribedBotCommand } from '../../commands/wake-subscribed-bot/wake-subscribed-bot.command';
import type { BotSubscriptionRepositoryPort } from '../../database/bot-subscription.repository.port';
import { BotSubscriptionEntity } from '../../domain/subscriptions/bot-subscription.entity';
import {
  BOT_STALL_CHECK_DELAY_MS,
  BOT_SUBSCRIPTIONS_PER_BOT,
} from '../../domain/subscriptions/bot-subscription.policy';
import type { BotStallChecksPort } from '../../infrastructure/bot-stall-checks.port';
import { BotSessionWaitResolver } from '../sessions/bot-session-wait.resolver';
import { BotSessionWatchResolver } from '../sessions/bot-session-watch.resolver';
import { BotWatchToolsFactory } from '../subscriptions/bot-watch-tools.factory';

const owner = emptyScope(testId('owner-1'), testId('org-1'));
const SESSION = testId<SessionId>('33333333-3333-4333-8333-333333333333');

function liveSession(state: TurnState, seq = 1, isResolved = false) {
  return sessionOf({
    id: SESSION,
    name: 'Research',
    state: isResolved ? 'resolved' : 'open',
    latestTurn: sessionTurnOf(seq, state),
  });
}

function stored(
  overrides: { resourceId?: string; wakes?: number; until?: 'task' | 'closed' } = {},
) {
  const until = overrides.until ?? 'task';
  return subscriptionOf({
    resourceId: overrides.resourceId ?? SESSION,
    until,
    watchedTurn: until === 'closed' ? null : 1,
    wakes: overrides.wakes ?? 0,
  });
}

function setup(
  options: {
    read?: WorkSessionEntity | Error | (() => WorkSessionEntity);
    following?: BotSubscriptionEntity[];
    /** The bot follows as many as it may: the write finds no room. */
    full?: boolean;
    replacedWatch?: string;
    hints?: string[];
  } = {},
) {
  const subscriptions = {
    subscribe: vi.fn<BotSubscriptionRepositoryPort['subscribe']>(async (subscription) =>
      options.full ? 'full' : subscription,
    ),
    findForBot: vi.fn<BotSubscriptionRepositoryPort['findForBot']>(
      async () => options.following ?? [],
    ),
    unsubscribe: vi.fn<BotSubscriptionRepositoryPort['unsubscribe']>(async () => true),
    attachTerminalWatch: vi.fn<BotSubscriptionRepositoryPort['attachTerminalWatch']>(
      async () => options.replacedWatch ?? null,
    ),
  };
  const queries = {
    execute: vi.fn(async (query: unknown) => {
      expect(query).toBeInstanceOf(FindSessionQuery);
      const read = options.read ?? liveSession('in_progress');
      if (read instanceof Error) throw read;
      return typeof read === 'function' ? read() : read;
    }),
  };
  const repository = botSubscriptionRepositoryFake(subscriptions);
  const commands = {
    execute: vi.fn(async (command: unknown) =>
      command instanceof WatchSessionTerminalCommand
        ? { sessionId: SESSION, watchId: 'watch-new', hints: options.hints ?? [] }
        : undefined,
    ),
  };
  const stallChecks = {
    schedule: vi.fn<BotStallChecksPort['schedule']>(async () => undefined),
  };
  const resolver = new BotSessionWatchResolver(
    repository,
    stallChecks,
    queryBusFake(queries.execute),
    commandBusFake(commands.execute),
    CALL_CLOCK,
  );
  const factory = new BotWatchToolsFactory(
    resolver,
    repository,
    new BotSessionWaitResolver(queryBusFake(queries.execute)),
  );
  const approvals = { request: vi.fn<BotApprovalRequesterPort['request']>() };
  const context: BotToolContext = {
    owner,
    organizationId: testId('org-1'),
    botId: testId('bot-1'),
    conversationId: 'bot-1',
    turnId: 'turn-1',
    homeHostId: null,
    timeZone: 'Europe/Madrid',
    permission: 'auto',
    permissions: NO_PERMISSIONS,
    approvals,
    budget: new BotTurnBudget(),
    clock: CALL_CLOCK,
    credentialScopes: ['sessions:read', 'sessions:write'],
  };
  const call = (name: string, input: unknown) => {
    const definition = factory.definitions().find((candidate) => candidate.name === name);
    if (!definition) throw new Error(`no tool ${name}`);
    return definition.bind(context).run(input, { signal: new AbortController().signal });
  };
  return { subscriptions, stallChecks, queries, commands, approvals, call, resolver, context };
}

describe('BotWatchToolsFactory', () => {
  it('follows the live task of a session the owner can read, for the turn that asked, without a card', async () => {
    const { subscriptions, queries, approvals, call } = setup({
      read: liveSession('requires_action', 2),
    });
    const result = await call('watch_session', { session_id: SESSION, purpose: 'research skills' });
    expect(queries.execute.mock.calls[0][0]).toMatchObject({ scope: owner, sessionId: SESSION });
    const saved = subscriptions.subscribe.mock.calls[0][0];
    expect(saved).toMatchObject({
      botId: 'bot-1',
      resourceId: SESSION,
      originTurnId: 'turn-1',
      purpose: 'research skills',
      until: 'task',
      watchedTurn: 2,
      credentialScopes: ['sessions:read', 'sessions:write'],
      timeZone: 'Europe/Madrid',
      // Input needed is already in front of the bot: only what comes next wakes it.
      lastTurn: 2,
      lastState: 'requires_action',
    });
    expect(approvals.request).not.toHaveBeenCalled();
    expect(result.isError).toBe(false);
    expect(result.content).toContain('task #2, until it ends');
  });

  it('follows the next task when the latest has already ended, and says so', async () => {
    const { subscriptions, call } = setup({ read: liveSession('completed', 3) });
    const result = await call('watch_session', { session_id: SESSION });
    expect(subscriptions.subscribe.mock.calls[0][0]).toMatchObject({ watchedTurn: 4, lastTurn: 3 });
    expect(result.content).toContain('task #4 (its next one)');
  });

  it('follows every task until the session closes when asked', async () => {
    const { subscriptions, call } = setup();
    await call('watch_session', { session_id: SESSION, until: 'closed' });
    expect(subscriptions.subscribe.mock.calls[0][0]).toMatchObject({
      until: 'closed',
      watchedTurn: null,
    });
  });

  // What breaks this: a bot following a session its owner cannot read.
  it('stores nothing for a session the owner cannot read, one that is closed, or one past the cap', async () => {
    const refused = setup({ read: new AppError(SessionErrors.NOT_FOUND) });
    expect((await refused.call('watch_session', { session_id: SESSION })).isError).toBe(true);
    expect(refused.subscriptions.subscribe).not.toHaveBeenCalled();

    const closed = setup({ read: liveSession('completed', 1, true) });
    const answer = await closed.call('watch_session', { session_id: SESSION });
    expect(answer.content).toContain('is closed');
    expect(closed.subscriptions.subscribe).not.toHaveBeenCalled();

    const full = setup({ full: true });
    expect(await full.call('watch_session', { session_id: SESSION })).toMatchObject({
      content: expect.stringContaining(`already follow ${BOT_SUBSCRIPTIONS_PER_BOT} sessions`),
      isError: true,
    });
    expect(full.subscriptions.subscribe).toHaveBeenCalledWith(
      expect.any(BotSubscriptionEntity),
      BOT_SUBSCRIPTIONS_PER_BOT,
    );
  });

  it("unwatches only the bot's own subscription, and lists what it follows", async () => {
    const { subscriptions, call } = setup({ following: [stored({ wakes: 2 })] });
    expect((await call('unwatch_session', { session_id: SESSION })).content).toBe(
      `You no longer follow session ${SESSION}.`,
    );
    expect(subscriptions.unsubscribe).toHaveBeenCalledWith('org-1', 'bot-1', SESSION);
    const listed = await call('list_watches', {});
    expect(subscriptions.findForBot).toHaveBeenCalledWith(
      'org-1',
      'bot-1',
      BOT_SUBSCRIPTIONS_PER_BOT,
    );
    expect(listed.content).toContain(`session ${SESSION} [task #1; woke you 2 of 20 times;`);
    expect(listed.content).toContain('— research');
  });

  // What breaks this: a session started on the host that the bot is told
  // was not, because storing its watch failed.
  // What breaks this: a session whose launch failed before the watch was
  // stored, so its one event found nobody, and the bot never hears of it.
  it('follows a started session from its first task, however far it got, and reconciles it at once', async () => {
    const { resolver, context, subscriptions, commands } = setup({
      read: liveSession('failed', 1),
    });
    expect(await resolver.follow(context, SESSION, 'first_task')).toContain(
      'You are subscribed to it',
    );
    expect(subscriptions.subscribe.mock.calls[0][0]).toMatchObject({
      until: 'task',
      purpose: null,
      watchedTurn: 1,
      lastTurn: null,
      lastState: null,
    });
    const [wake] = commands.execute.mock.calls[0];
    expect(wake).toBeInstanceOf(WakeSubscribedBotCommand);
    expect(wake).toMatchObject({
      subscriptionId: subscriptions.subscribe.mock.calls[0][0].id,
    });
  });

  // What breaks this: a prompt whose task finished before the watch was
  // stored, counted as the next task's or as already known, so the bot that
  // was told to wait is never woken.
  it('follows the task a prompt opened by its number, unknown, and reconciles it at once', async () => {
    const { resolver, context, subscriptions, commands } = setup({
      read: liveSession('completed', 3),
    });
    expect(await resolver.follow(context, SESSION, { turn: 3 })).toContain(
      'You are subscribed to it',
    );
    expect(subscriptions.subscribe.mock.calls[0][0]).toMatchObject({
      watchedTurn: 3,
      lastTurn: null,
      lastState: null,
    });
    const [wake] = commands.execute.mock.calls[0];
    expect(wake).toBeInstanceOf(WakeSubscribedBotCommand);
  });

  // What breaks this: a session stuck at its launch (host offline, a trust
  // prompt) that the bot never hears of, since no state it waits on comes.
  it('owes the task it hands off a stall check a few minutes later', async () => {
    const { resolver, context, subscriptions, stallChecks } = setup();
    await resolver.follow(context, SESSION, 'first_task');
    await resolver.follow(context, SESSION, { turn: 3 });

    const [[started, firstAt], [sent]] = stallChecks.schedule.mock.calls;
    expect(started).toEqual({
      subscriptionId: subscriptions.subscribe.mock.calls[0][0].id,
      botId: 'bot-1',
      sessionId: SESSION,
      turn: 1,
      check: 1,
      look: expect.objectContaining({ step: -1, since: CALL_AT.getTime() }),
    });
    expect(sent.turn).toBe(3);
    expect(firstAt.getTime()).toBe(
      Time.fromDate(CALL_AT)
        .add(Duration.milliseconds(BOT_STALL_CHECK_DELAY_MS))
        .toEpochMilliseconds(),
    );
  });

  // What breaks this: a bot that watches a session it did not start (the
  // person's, another bot's) hears nothing until the task ends, and an agent
  // gone quiet half way sits unseen.
  it('owes a watched running task its looks, from the session as it is now', async () => {
    const { stallChecks, call } = setup({ read: liveSession('in_progress', 2) });
    const result = await call('watch_session', { session_id: SESSION });
    const [[first, firstAt]] = stallChecks.schedule.mock.calls;
    expect(stallChecks.schedule).toHaveBeenCalledTimes(1);
    expect(first).toMatchObject({
      turn: 2,
      check: 1,
      look: { step: -1, since: CALL_AT.getTime() },
    });
    expect(firstAt.getTime()).toBe(
      Time.fromDate(CALL_AT)
        .add(Duration.milliseconds(BOT_STALL_CHECK_DELAY_MS))
        .toEpochMilliseconds(),
    );
    expect(result.content).toContain('when something moved');
  });

  // What breaks this: a watch until the session closes names no task, so
  // its running task got no looks and was reported as not running.
  it('owes the running task of a watch until the session closes its looks too', async () => {
    const { stallChecks, call } = setup({ read: liveSession('in_progress', 4) });
    await call('watch_session', { session_id: SESSION, until: 'closed' });
    expect(stallChecks.schedule.mock.calls.map(([check]) => check.turn)).toEqual([4]);
  });

  it('owes no look at a task that is not running', async () => {
    const waiting = setup({ read: liveSession('requires_action', 2) });
    await waiting.call('watch_session', { session_id: SESSION });
    expect(waiting.stallChecks.schedule).not.toHaveBeenCalled();

    const ended = setup({ read: liveSession('completed', 3) });
    await ended.call('watch_session', { session_id: SESSION });
    expect(ended.stallChecks.schedule).not.toHaveBeenCalled();
  });

  // What breaks this: a bot that unblocks a session and is never told how
  // the task went, since the input it answered counted as its last news.
  it('follows the live task a bot unblocked from now, the answered input already known', async () => {
    const { resolver, context, subscriptions, stallChecks } = setup({
      read: liveSession('requires_action', 2),
    });
    await resolver.follow(context, SESSION, 'now');
    expect(subscriptions.subscribe.mock.calls[0][0]).toMatchObject({
      watchedTurn: 2,
      lastTurn: 2,
      lastState: 'requires_action',
    });
    expect(stallChecks.schedule.mock.calls[0][0]).toMatchObject({ turn: 2, check: 1 });
  });

  // What breaks this: a bot that follows a session until it closes unblocks
  // it once, and is silently left following that one task.
  it('never narrows a watch the bot already has when a tool follows the task it set going', async () => {
    const { resolver, context, subscriptions, stallChecks } = setup({
      read: liveSession('requires_action', 2),
      following: [stored({ until: 'closed' })],
    });
    await resolver.follow(context, SESSION, 'now');
    expect(subscriptions.subscribe.mock.calls[0][0]).toMatchObject({
      until: 'closed',
      purpose: 'research',
    });
    expect(stallChecks.schedule.mock.calls[0][0]).toMatchObject({ turn: 2, check: 1 });
  });

  // What breaks this: an agent that finishes between the answer and the
  // watch, whose end then reads as already known, so the bot that unblocked
  // it is never told how it went.
  it('follows the task a bot answered by its number, so an end before the watch still wakes it', async () => {
    const { resolver, context, subscriptions, commands } = setup({
      read: liveSession('completed', 2),
    });
    await resolver.follow(context, SESSION, { answered: 2 });
    expect(subscriptions.subscribe.mock.calls[0][0]).toMatchObject({
      watchedTurn: 2,
      lastTurn: 2,
      lastState: 'requires_action',
    });
    expect(commands.execute.mock.calls[0][0]).toBeInstanceOf(WakeSubscribedBotCommand);
  });

  it('stores nothing and stages nothing when the bot said not to watch', async () => {
    const { resolver, context, subscriptions, stallChecks } = setup();
    expect(await resolver.follow(context, SESSION, 'now', false)).toContain(
      'You are not watching it',
    );
    expect(subscriptions.subscribe).not.toHaveBeenCalled();
    expect(stallChecks.schedule).not.toHaveBeenCalled();
  });

  it('keeps the watch it stored when its stall check cannot be staged', async () => {
    const { resolver, context, stallChecks } = setup();
    stallChecks.schedule.mockRejectedValueOnce(new Error('connection reset'));
    expect(await resolver.follow(context, SESSION, 'first_task')).toContain(
      'You are subscribed to it',
    );
  });

  it("says when sessions_start's watch could not be stored rather than throw", async () => {
    const { resolver, context, subscriptions, commands, stallChecks } = setup();

    subscriptions.subscribe.mockRejectedValueOnce(new Error('connection reset'));
    expect(await resolver.follow(context, SESSION, 'first_task')).toBe(
      'It could not be watched (connection reset), so nothing will wake you for it. Read it now with get_session, and use check_back if you must come back to it.',
    );
    expect(commands.execute).not.toHaveBeenCalled();
    expect(stallChecks.schedule).not.toHaveBeenCalled();
  });
});

describe('watch_session with a pattern', () => {
  it('has the session watch its terminal as the owner, and the subscription name the watch', async () => {
    const { commands, subscriptions, call } = setup();
    const result = await call('watch_session', { session_id: SESSION, pattern: 'FAIL|Error' });
    const made = commands.execute.mock.calls
      .map(([command]) => command)
      .find((command) => command instanceof WatchSessionTerminalCommand);
    expect(made).toMatchObject({ scope: owner, sessionId: SESSION, pattern: 'FAIL|Error' });
    expect(subscriptions.attachTerminalWatch).toHaveBeenCalledWith(expect.any(String), {
      id: 'watch-new',
      pattern: 'FAIL|Error',
    });
    expect(result.content).toContain('new line matching “FAIL|Error”');
    expect(result.content).toContain('not the line');
  });

  it('removes the watch a new pattern replaces, and says when the host cannot watch yet', async () => {
    const { commands, call } = setup({ replacedWatch: 'watch-old', hints: ['host_offline'] });
    const result = await call('watch_session', { session_id: SESSION, pattern: 'PASS' });
    const removed = commands.execute.mock.calls
      .map(([command]) => command)
      .find((command) => command instanceof UnwatchSessionTerminalCommand);
    expect(removed).toMatchObject({ sessionId: SESSION, watchId: 'watch-old' });
    expect(result.content).toContain('starts when it reconnects');
  });
});

describe('wait_for_session', () => {
  afterEach(() => vi.useRealTimers());

  it('answers at once when the task already ended, reading the session in the owner’s scope', async () => {
    const { call, queries } = setup({ read: liveSession('completed') });
    const result = await call('wait_for_session', { session_id: SESSION, seconds: 30 });
    expect(result.content).toMatch(/finished its task \(after 0s\)/);
    // The chat names the session over what the bot says it heard.
    expect(result.data?.sessionId).toBe(SESSION);
    expect(queries.execute).toHaveBeenCalledTimes(1);
    expect(queries.execute.mock.calls[0][0]).toMatchObject({ scope: owner, sessionId: SESSION });
  });

  it('waits until the task asks for input, reading again every few seconds', async () => {
    vi.useFakeTimers();
    let reads = 0;
    const { call } = setup({
      read: () => liveSession(++reads < 3 ? 'in_progress' : 'requires_action'),
    });
    const waiting = call('wait_for_session', { session_id: SESSION, seconds: 60 });
    await vi.advanceTimersByTimeAsync(6_000);
    const result = await waiting;
    expect(reads).toBe(3);
    expect(result.content).toMatch(/needs input \(after 6s\)/);
  });

  it('says the session is still working when its time runs out', async () => {
    vi.useFakeTimers();
    const { call } = setup({ read: liveSession('in_progress') });
    const waiting = call('wait_for_session', { session_id: SESSION, seconds: 10 });
    await vi.advanceTimersByTimeAsync(10_000);
    expect((await waiting).content).toMatch(/still working after 9s/);
  });

  // What breaks this: a machine whose clock is set while a bot waits, which
  // would end the wait at once, or hold the turn for as long as it went back.
  it.each([
    ['forward', '2027-01-01T00:00:00Z'],
    ['back', '2020-01-01T00:00:00Z'],
  ])('waits as long as it was asked when the clock is set %s meanwhile', async (_, setTo) => {
    vi.useFakeTimers();
    let answered = false;
    const { call, queries } = setup({ read: liveSession('in_progress') });
    const waiting = call('wait_for_session', { session_id: SESSION, seconds: 9 }).finally(() => {
      answered = true;
    });
    await vi.advanceTimersByTimeAsync(1_000);
    vi.setSystemTime(new Date(setTo));
    await vi.advanceTimersByTimeAsync(7_000);
    expect(answered).toBe(false);
    await vi.advanceTimersByTimeAsync(1_000);
    expect((await waiting).content).toMatch(/still working after 9s/);
    expect(queries.execute).toHaveBeenCalledTimes(4);
  });

  // What breaks this: a turn idling on a session minute after minute instead
  // of ending and being woken (#1352: 60 seconds, once a turn).
  it('refuses a second wait in one turn, reading nothing, and a wait past 60 seconds', async () => {
    const { call, queries } = setup({ read: liveSession('completed') });
    const long = await call('wait_for_session', { session_id: SESSION, seconds: 61 });
    expect(long.isError).toBe(true);
    await call('wait_for_session', { session_id: SESSION });
    const second = await call('wait_for_session', { session_id: SESSION });
    expect(second.isError).toBe(true);
    expect(second.content).toContain('watch_session');
    expect(queries.execute).toHaveBeenCalledTimes(1);
  });
});
