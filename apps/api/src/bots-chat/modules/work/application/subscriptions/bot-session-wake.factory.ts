import type { WorkSessionEntity } from '../../../../../sessions/domain/work-session.entity';
import { BotSubscriptionEntity } from '../../domain/subscriptions/bot-subscription.entity';
import {
  type CheckFinding,
  type SessionWake,
  type WakeDecision,
  type WatchedTask,
} from '../../domain/subscriptions/bot-subscription.policy';

/** What a wake tells the bot, from the subscription, the session read now and the decision. */
export function stateWakeOf(
  subscription: BotSubscriptionEntity,
  session: WorkSessionEntity,
  task: WatchedTask,
  decision: Extract<WakeDecision, { kind: 'wake' }>,
): SessionWake {
  return {
    ...wakeOf(subscription, session, decision.ends),
    cause: {
      kind: 'state',
      task,
      state: decision.state,
      // A watch that never matched says so once its task is over.
      silentPattern:
        subscription.terminalWatch && subscription.matches === 0
          ? subscription.terminalWatch.pattern
          : null,
    },
  };
}

/** What a terminal match tells the bot: the subscription's watch, and the runner's count. */
export function matchWakeOf(
  subscription: BotSubscriptionEntity,
  session: WorkSessionEntity,
  watch: { id: string; pattern: string },
  count: number,
  ends: boolean,
): SessionWake {
  return {
    ...wakeOf(subscription, session, ends),
    cause: {
      kind: 'match',
      turn: session.latestTurn?.seq ?? 0,
      watchId: watch.id,
      pattern: watch.pattern,
      count,
    },
  };
}

function wakeOf(
  subscription: BotSubscriptionEntity,
  session: WorkSessionEntity,
  ends: boolean,
): Omit<SessionWake, 'cause'> {
  return {
    subscriptionId: subscription.id,
    sessionId: session.id,
    sessionName: session.name,
    purpose: subscription.purpose,
    ends,
    cloudLink: session.place === 'cloud' ? (session.vendorUrl ?? '') : null,
  };
}

/** What a check of a handed-off task tells the bot: the task as read now, still followed. */
export function checkWakeOf(
  subscription: BotSubscriptionEntity,
  session: WorkSessionEntity,
  task: WatchedTask,
  finding: CheckFinding,
  minutes: number | null,
): SessionWake {
  const cause: SessionWake['cause'] =
    finding.kind === 'progress' ? { ...finding, task, minutes } : { ...finding, task };
  return { ...wakeOf(subscription, session, false), cause };
}
