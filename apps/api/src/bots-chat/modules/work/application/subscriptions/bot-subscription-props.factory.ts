import { type BotId, type OrganizationId, type Scope } from '@oppenheimer/shared';
import type { WorkSessionEntity } from '../../../../../sessions/domain/work-session.entity';
import {
  BotSubscriptionEntity,
  type PullRequestRef,
} from '../../domain/subscriptions/bot-subscription.entity';
import {
  type BotSubscriptionUntil,
  type BotWatchFrom,
  watchStartOf,
} from '../../domain/subscriptions/bot-subscription.policy';

/** The turn that asks to be woken, as its subscription remembers it. */
interface SubscribingTurn {
  organizationId: OrganizationId;
  botId: BotId;
  turnId: string;
  credentialScopes: readonly Scope[] | null;
  timeZone: string;
}

/**
 * A new subscription from the turn that asked for it and the session as it
 * stands. One the bot made by starting the session, or by prompting it,
 * follows that task and knows none of it yet, however far it got before
 * the watch was stored; one made later follows the live task, or the next,
 * and counts what the bot can already read as told.
 */
export function subscribePropsOf(
  asker: SubscribingTurn,
  session: WorkSessionEntity,
  options: { until: BotSubscriptionUntil; purpose: string | null; from: BotWatchFrom },
): Parameters<typeof BotSubscriptionEntity.subscribe>[0] {
  const { watchedTurn, known } = watchStartOf(options.from, session.latestTurn);
  return {
    organizationId: asker.organizationId,
    botId: asker.botId,
    sessionId: session.id,
    originTurnId: asker.turnId,
    purpose: options.purpose,
    until: options.until,
    watchedTurn,
    credentialScopes: asker.credentialScopes,
    timeZone: asker.timeZone,
    known,
  };
}

/** A new pull request subscription from the turn that asked for it and the repository it resolved. */
export function pullRequestSubscribePropsOf(
  asker: SubscribingTurn,
  pullRequest: PullRequestRef,
  purpose: string | null,
): Parameters<typeof BotSubscriptionEntity.subscribeToPullRequest>[0] {
  const { organizationId, botId, turnId, credentialScopes, timeZone } = asker;
  return {
    organizationId,
    botId,
    pullRequest,
    purpose,
    credentialScopes,
    timeZone,
    originTurnId: turnId,
  };
}
