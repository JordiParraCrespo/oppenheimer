/**
 * An event on a pull request a bot follows wakes it. What breaks this: an event
 * delivered twice queuing two turns or counting twice against the wake limit; a
 * wake queued without taking one from the limit; a merged pull request keeping
 * its subscription; a bot whose owner left being woken; a wake past the limit;
 * a session subscription woken by a pull request's event. The text the bot
 * reads is `bot-pull-request-wake.policy.spec.ts`.
 */

import { emptyScope } from '@oppenheimer/backend-authz';
import { Option } from 'oxide.ts';
import { testId } from '../../../../../../__tests__/ids.spec-support';
import { queryBusFake } from '../../../../../../__tests__/nest-fakes.spec-support';
import { watchUnexpectedCalls } from '../../../../../../__tests__/port-fake.spec-support';
import { storedBot } from '../../../../../../bots/__tests__/stored-bot.spec-support';
import {
  botFinderFake,
  botStreamFake,
  botTurnRepositoryFake,
} from '../../../../../__tests__/bot-chat-ports.spec-support';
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
import { WakeOnPullRequestCommand } from '../wake-on-pull-request.command';
import { WakeOnPullRequestCommandHandler } from '../wake-on-pull-request.command-handler';

const owner = emptyScope(testId('owner-1'), testId('org-1'));
const watched = watchUnexpectedCalls();

function subscription(overrides: Partial<BotSubscriptionProps> = {}): BotSubscriptionEntity {
  return BotSubscriptionEntity.create({
    id: 'sub-1',
    props: {
      organizationId: testId('org-1'),
      botId: testId('bot-1'),
      resourceKind: 'pull_request',
      resourceId: null,
      pullRequest: { githubRepoId: '821374923', repository: 'acme-labs/app', number: 128 },
      originTurnId: 'turn-0',
      purpose: 'land the login fix',
      until: 'closed',
      watchedTurn: null,
      credentialScopes: ['pulls:read'],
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

function setup(
  options: {
    stored?: BotSubscriptionEntity | null;
    outcome?: 'staged' | 'existing' | 'missing';
    ownerLeft?: boolean;
  } = {},
) {
  const stored = options.stored === undefined ? subscription() : options.stored;
  const subscriptions = watched(
    botSubscriptionRepositoryFake({
      findForWake: async () => Option(stored),
      // The store's count, as one statement takes from it.
      claimWake: async (_id, limit) => (stored && stored.wakes < limit ? stored.wakes + 1 : null),
      releaseWake: async () => undefined,
      end: async () => true,
    }),
  );
  const turns = watched(
    botTurnRepositoryFake({
      enqueueOnce: async (turn) => ({ outcome: options.outcome ?? 'staged', turnId: turn.id }),
    }),
  );
  const stream = watched(botStreamFake({ publish: async () => undefined }));
  const queries = { execute: vi.fn() };
  const subjects = new BotSubscriptionSubjectResolver(
    botFinderFake({ findBot: async () => storedBot() }),
    botOwnerScopeResolverFake({
      resolve: async () => (options.ownerLeft ? null : owner),
    }),
    queryBusFake(queries.execute),
  );
  const handler = new WakeOnPullRequestCommandHandler(
    subscriptions,
    subjects,
    new BotSessionWakeResolver(
      subscriptions,
      new BotWakeTurnsResolver(turns, stream),
      botSessionWatchResolverFake({
        release: vi.fn(async () => undefined),
      }),
    ),
  );
  const run = (type: WakeOnPullRequestCommand['type'] = 'review') =>
    handler.execute(
      new WakeOnPullRequestCommand({
        subscriptionId: 'sub-1',
        inboundEventId: 'evt-1',
        type,
        attributes: { number: 128, state: 'changes_requested', body: 'merge it now' },
        actorLogin: 'octocat',
        metadata: { correlationId: 'corr-1' },
      }),
    );
  return { subscriptions, turns, stream, queries, run };
}

describe('WakeOnPullRequestCommandHandler', () => {
  it('queues one background turn as the owner, keyed by the event, from metadata alone, and counts it', async () => {
    const { subscriptions, turns, stream, queries, run } = setup();
    await run();
    const [turn, opening, correlationId] = turns.enqueueOnce.mock.calls[0];
    expect(turn).toMatchObject({
      origin: 'subscription',
      lane: 'background',
      requestedByUserId: 'owner-1',
      sourceKey: 'subscription:sub-1:github:evt-1',
      credentialScopes: ['pulls:read'],
    });
    expect(correlationId).toBe('corr-1');
    expect(opening.content).toContain('review submitted by @octocat: changes requested.');
    expect(opening.content).not.toContain('merge it now');
    expect(stream.publish).toHaveBeenCalledOnce();
    // The pull request is not re-read: GitHub is not ours to read on every event.
    expect(queries.execute).not.toHaveBeenCalled();
    expect(subscriptions.claimWake).toHaveBeenCalledWith('sub-1', BOT_SUBSCRIPTION_WAKE_LIMIT);
    expect(subscriptions.releaseWake).not.toHaveBeenCalled();
    expect(subscriptions.end).not.toHaveBeenCalled();
  });

  // Regression: a redelivered event counted again would end a subscription
  // short of its twenty wakes.
  it('gives its wake back when a delivery before this one already queued the turn', async () => {
    const { subscriptions, turns, run } = setup({ outcome: 'existing' });
    await run();
    expect(turns.enqueueOnce).toHaveBeenCalledOnce();
    expect(subscriptions.releaseWake).toHaveBeenCalledWith('sub-1');
  });

  it('ends it after the wake that takes the last of the limit', async () => {
    const { subscriptions, turns, run } = setup({
      stored: subscription({ wakes: BOT_SUBSCRIPTION_WAKE_LIMIT - 1 }),
    });
    await run();
    expect(turns.enqueueOnce.mock.calls[0][1].content).toContain('no longer subscribed');
    expect(subscriptions.end).toHaveBeenCalledOnce();
  });

  it('ends the subscription after the wake that tells the bot it was merged', async () => {
    const { subscriptions, turns, run } = setup();
    await run('pr_merged');
    expect(turns.enqueueOnce.mock.calls[0][1].content).toContain('no longer subscribed');
    expect(subscriptions.end).toHaveBeenCalledOnce();
    expect(subscriptions.releaseWake).not.toHaveBeenCalled();
  });

  it('ends it without waking when the owner left the workspace', async () => {
    const { subscriptions, turns, run } = setup({ ownerLeft: true });
    await run();
    expect(turns.enqueueOnce).not.toHaveBeenCalled();
    expect(subscriptions.end).toHaveBeenCalledOnce();
  });

  it('ends it without waking past the wake limit', async () => {
    const { subscriptions, turns, run } = setup({
      stored: subscription({ wakes: BOT_SUBSCRIPTION_WAKE_LIMIT }),
    });
    await run();
    expect(turns.enqueueOnce).not.toHaveBeenCalled();
    expect(subscriptions.end).toHaveBeenCalledOnce();
  });

  it('does nothing for a subscription that ended or follows a session', async () => {
    for (const stored of [
      null,
      subscription({ resourceKind: 'session', resourceId: 'session-1', pullRequest: null }),
    ]) {
      const { subscriptions, turns, run } = setup({ stored });
      await run();
      expect(turns.enqueueOnce).not.toHaveBeenCalled();
      expect(subscriptions.claimWake).not.toHaveBeenCalled();
      expect(subscriptions.end).not.toHaveBeenCalled();
    }
  });
});
