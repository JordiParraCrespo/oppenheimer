/**
 * A session's terminal printed what a bot watches it for, and the bot is
 * woken. What breaks this: the matched text
 * reaching the bot (it never leaves the host, and the event carries none);
 * a report delivered twice, or one older than the count the bot was already
 * woken for, queuing a second turn; a match past the wake limit waking the
 * bot; a watch nobody follows any more left running on the host.
 */

import { emptyScope } from '@oppenheimer/backend-authz';
import { Option } from 'oxide.ts';
import { testId } from '../../../../../../__tests__/ids.spec-support';
import { commandBusFake, queryBusFake } from '../../../../../../__tests__/nest-fakes.spec-support';
import { watchUnexpectedCalls } from '../../../../../../__tests__/port-fake.spec-support';
import { storedBot } from '../../../../../../bots/__tests__/stored-bot.spec-support';
import { UnwatchSessionTerminalCommand } from '../../../../../../sessions/commands/unwatch-session-terminal/unwatch-session-terminal.command';
import type { WorkSessionEntity } from '../../../../../../sessions/domain/work-session.entity';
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
import { WakeOnTerminalMatchCommand } from '../wake-on-terminal-match.command';
import { WakeOnTerminalMatchCommandHandler } from '../wake-on-terminal-match.command-handler';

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
      purpose: 'watch the test run',
      until: 'closed',
      watchedTurn: null,
      credentialScopes: null,
      timeZone: 'Europe/Madrid',
      lastTurn: null,
      lastState: null,
      wakes: 0,
      terminalWatch: { id: 'watch-1', pattern: 'FAIL' },
      matches: 0,
      taskEvents: null,
      version: 1,
      ...overrides,
    },
  });
}

/** The session as its owner reads it, on its second task. */
function session(): WorkSessionEntity {
  return sessionOf({
    name: 'Test run',
    latestTurn: { ...sessionTurnOf(2, 'in_progress'), prompt: 'Run the tests' },
  });
}

function setup(stored: BotSubscriptionEntity | null = subscription()) {
  const subscriptions = watched(
    botSubscriptionRepositoryFake({
      findForTerminalWatch: async () => Option(stored),
      recordWake: async () => true,
      end: async () => true,
    }),
  );
  const turns = watched(
    botTurnRepositoryFake({
      enqueueOnce: async (turn) => ({ outcome: 'staged', turnId: turn.id }),
    }),
  );
  const stream = watched(botStreamFake({ publish: async () => undefined }));
  const subjects = new BotSubscriptionSubjectResolver(
    botFinderFake({ findBot: async () => storedBot() }),
    botOwnerScopeResolverFake({ resolve: async () => owner }),
    queryBusFake(async () => session()),
  );
  const watches = { release: vi.fn(async () => undefined) };
  const commands = { execute: vi.fn(async (_command: unknown) => true) };
  const handler = new WakeOnTerminalMatchCommandHandler(
    subscriptions,
    subjects,
    new BotSessionWakeResolver(
      subscriptions,
      new BotWakeTurnsResolver(turns, stream),
      botSessionWatchResolverFake(watches),
    ),
    commandBusFake(commands.execute),
  );
  const run = (count: number) =>
    handler.execute(
      new WakeOnTerminalMatchCommand({
        organizationId: testId('org-1'),
        sessionId: testId('session-1'),
        watchId: 'watch-1',
        count,
      }),
    );
  return { subscriptions, turns, stream, watches, commands, run };
}

describe('WakeOnTerminalMatchCommandHandler', () => {
  it('queues one turn saying the pattern matched and how often, never the text, and records the count', async () => {
    const { turns, stream, subscriptions, run } = setup();
    await run(3);

    const [turn, opening] = turns.enqueueOnce.mock.calls[0];
    expect(turn).toMatchObject({
      botId: 'bot-1',
      origin: 'subscription',
      sourceKey: 'subscription:sub-1:match:watch-1:3',
    });
    expect(opening.event).toEqual({
      kind: 'session',
      subscriptionId: 'sub-1',
      sessionId: 'session-1',
      sessionName: 'Test run',
      turn: 2,
      state: 'matched',
      match: { pattern: 'FAIL', count: 3 },
    });
    expect(opening.content).toContain('matching “FAIL” (3 matching lines so far)');
    expect(stream.publish).toHaveBeenCalledWith('bot-1', expect.objectContaining({ type: 'turn' }));
    const recorded = subscriptions.recordWake.mock.calls[0][0];
    expect([recorded.matches, recorded.wakes]).toEqual([3, 1]);
  });

  it('wakes nobody for a count the bot was already woken for', async () => {
    const { turns, subscriptions, run } = setup(subscription({ matches: 5, wakes: 2 }));
    await run(5);
    await run(4);
    expect(turns.enqueueOnce).not.toHaveBeenCalled();
    expect(subscriptions.recordWake).not.toHaveBeenCalled();
  });

  it('removes a watch nobody follows any more, waking nobody', async () => {
    const { turns, commands, run } = setup(null);
    await run(1);
    expect(turns.enqueueOnce).not.toHaveBeenCalled();
    expect(commands.execute).toHaveBeenCalledWith(expect.any(UnwatchSessionTerminalCommand));
    expect(commands.execute.mock.calls[0][0]).toMatchObject({
      organizationId: 'org-1',
      sessionId: 'session-1',
      watchId: 'watch-1',
    });
  });

  it('ends the subscription and its watch at the wake limit, the last wake saying so', async () => {
    const atLimit = setup(subscription({ wakes: BOT_SUBSCRIPTION_WAKE_LIMIT }));
    await atLimit.run(9);
    expect(atLimit.turns.enqueueOnce).not.toHaveBeenCalled();
    expect(atLimit.subscriptions.end).toHaveBeenCalled();
    expect(atLimit.watches.release).toHaveBeenCalled();

    const last = setup(subscription({ wakes: BOT_SUBSCRIPTION_WAKE_LIMIT - 1 }));
    await last.run(9);
    expect(last.turns.enqueueOnce.mock.calls[0][1].content).toContain(
      'You are no longer subscribed to it after this.',
    );
    expect(last.subscriptions.end).toHaveBeenCalled();
    expect(last.subscriptions.recordWake).not.toHaveBeenCalled();
  });
});
