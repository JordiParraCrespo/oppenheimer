import type { BotCheckBackEvent, BotFollowUpNotify, BotMessageEvent } from '@oppenheimer/shared';
import { Duration } from '@oppenheimer/shared/time';
import { eventNote } from '../messages/bot-history.policy';
import { BotMessageEntity } from '../messages/bot-message.entity';
import { promptText } from '../tools/bot-prompt-text.policy';
import { formatToolTime } from '../tools/bot-tool-text.policy';
import { BotTurnEntity } from '../turns/bot-turn.entity';

/**
 * A bot checking back on anything it delegated or waits on (`check_back`),
 * as rules: the
 * backoff its looks follow, what a look is keyed on and what its turn opens
 * with. Pure. What a follow-up is, and when each of its looks is due, is
 * `bot-follow-up.policy.ts`.
 *
 * A look is one turn of a chain: the looks at one follow-up, named by the
 * follow-up's id (before follow-ups were rows, by the id of the turn that
 * started it). The key `check_back:<chain>:<step>` is the same however often
 * a look's job is delivered, so it queues one turn.
 */

/** The first look of a chain with no time given, in minutes. */
export const BOT_CHECK_BACK_FIRST_MINUTES = 5;
/** The longest wait between two looks of the standard backoff, in minutes. */
export const BOT_CHECK_BACK_MAX_GAP_MINUTES = 120;
/** How long a follow-up lasts at most, from the call that made it: its deadline is never later. */
export const BOT_CHECK_BACK_HORIZON_MS = Duration.days(1).toMilliseconds();
/** The time a call may give, in minutes from now. */
export const BOT_CHECK_BACK_MINUTES = { min: 1, max: 240 } as const;

/** Where a look's turn's key begins: a look is `check_back:<chain>:<step>`. */
export const CHECK_BACK_KEY_PREFIX = 'check_back:';

/**
 * The standard wait before look `step` (from 0), in minutes: 5, 10, 20, 40,
 * 80, then every 120.
 */
export function checkBackDelayMinutes(step: number): number {
  return Math.min(BOT_CHECK_BACK_FIRST_MINUTES * 2 ** step, BOT_CHECK_BACK_MAX_GAP_MINUTES);
}

/** The steps of the backoff before it reaches its longest gap, as the tool's description says them. */
export function checkBackBackoffText(): string {
  const steps: number[] = [];
  for (let step = 0; checkBackDelayMinutes(step) < BOT_CHECK_BACK_MAX_GAP_MINUTES; step += 1) {
    steps.push(checkBackDelayMinutes(step));
  }
  return `${steps.join(', ')} minutes`;
}

/** The chain a look belongs to, as its turn's opening event carries it. */
export interface CheckBackChain {
  chainId: string;
  step: number;
  chainStartedAt: Date;
}

/** One look's turn: its chain and step, when the chain started, and what it is about. */
export interface CheckBackLook extends CheckBackChain {
  about: string;
}

/** The chain a turn's opening event says it is a look of; null for a turn that is no look. */
export function checkBackChainOf(event: BotMessageEvent | null | undefined): CheckBackChain | null {
  if (event?.kind !== 'check_back') return null;
  const chainStartedAt = new Date(event.chainStartedAt);
  if (Number.isNaN(chainStartedAt.getTime())) return null;
  return { chainId: event.chainId, step: event.step, chainStartedAt };
}

/** The key a look's turn is queued under, so a job delivered twice queues one turn. */
export function checkBackSourceKey(chainId: string, step: number): string {
  return `${CHECK_BACK_KEY_PREFIX}${chainId}:${step}`;
}

/**
 * What a look's turn opens with, besides its chain: a look at a follow-up,
 * with what counts as done and what was last verified; the turn that tells
 * the person a follow-up expired; or a look staged before follow-ups were
 * rows, which has neither.
 */
export type CheckBackOpening =
  | { kind: 'legacy' }
  | { kind: 'look' | 'expired'; followUp: CheckBackFollowUp };

/** What a follow-up's look or expiry is told of it. */
export interface CheckBackFollowUp {
  condition: string | null;
  notify: BotFollowUpNotify;
  deadlineAt: Date;
  lastVerifiedState: string | null;
  lastVerifiedAt: Date | null;
}

/**
 * The turn a look queues and the event line that opens it: in the
 * background lane, as a subscription's wake is, with the scopes and zone of
 * the turn that set it, keyed by its chain and step (an expiry by its
 * follow-up, so it is told once).
 */
export function checkBackTurn(
  props: Omit<Parameters<typeof BotTurnEntity.queue>[0], 'origin' | 'sourceKey' | 'lane'>,
  look: CheckBackLook,
  opening: CheckBackOpening = { kind: 'legacy' },
): { turn: BotTurnEntity; opening: BotMessageEntity } {
  const turn = BotTurnEntity.queue({
    ...props,
    origin: 'check_back',
    lane: 'background',
    sourceKey:
      opening.kind === 'expired'
        ? `${CHECK_BACK_KEY_PREFIX}${look.chainId}:expired`
        : checkBackSourceKey(look.chainId, look.step),
  });
  const event: BotCheckBackEvent = {
    kind: 'check_back',
    chainId: look.chainId,
    step: look.step,
    chainStartedAt: look.chainStartedAt.toISOString(),
    about: look.about,
    ...(opening.kind === 'expired' ? { ended: 'expired' as const } : {}),
  };
  const line = BotMessageEntity.createNew({
    organizationId: props.organizationId,
    botId: props.botId,
    turnId: turn.id,
    role: 'event',
    content: checkBackOpeningText(look, opening, props.timeZone ?? 'UTC'),
    event,
    steps: [],
    position: 0,
  });
  return { turn, opening: line };
}

/** How a look is told when the person hears of it, by the follow-up's rule. */
const NOTIFY_TEXT: Record<BotFollowUpNotify, () => string> = {
  changes: () => promptText('core/wake-check-back.notify-changes'),
  outcome: () => promptText('core/wake-check-back.notify-outcome'),
  success: () => promptText('core/wake-check-back.notify-success'),
};

function checkBackOpeningText(
  look: CheckBackLook,
  opening: CheckBackOpening,
  timeZone: string,
): string {
  const startedAt = formatToolTime(look.chainStartedAt, timeZone);
  if (opening.kind === 'legacy') {
    return promptText('core/wake-check-back.opening', {
      look: String(look.step + 1),
      startedAt,
      about: look.about,
    });
  }
  const { followUp } = opening;
  const slots = {
    followUpId: look.chainId,
    startedAt,
    deadline: formatToolTime(followUp.deadlineAt, timeZone),
    about: look.about,
    condition: followUp.condition ?? promptText('core/wake-check-back.no-condition'),
    lastVerified:
      followUp.lastVerifiedState && followUp.lastVerifiedAt
        ? promptText('core/wake-check-back.last-verified', {
            state: followUp.lastVerifiedState,
            at: formatToolTime(followUp.lastVerifiedAt, timeZone),
          })
        : promptText('core/wake-check-back.none-verified'),
  };
  if (opening.kind === 'expired') {
    return promptText('core/wake-check-back.expired-opening', slots);
  }
  return promptText('core/wake-check-back.follow-up-opening', {
    ...slots,
    look: String(look.step + 1),
    notify: NOTIFY_TEXT[followUp.notify](),
  });
}

/** What a look's turn is asked: the look as Oppenheimer's note, then what to do about it. */
export function checkBackPrompt(event: BotCheckBackEvent, content: string): string {
  const ask =
    event.ended === 'expired' ? 'core/wake-check-back.ask-expired' : 'core/wake-check-back.ask';
  return `${eventNote(content)}\n\n${promptText(ask)}`;
}
