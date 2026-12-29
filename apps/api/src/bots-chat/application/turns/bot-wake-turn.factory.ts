import { botDefaultModel } from '@oppenheimer/shared';
import type { BotEntity } from '../../../bots/domain/bot.entity';
import type { BotFollowUpEntity } from '../../domain/follow-ups/bot-follow-up.entity';
import type { BotTurnEntity } from '../../domain/turns/bot-turn.entity';

/** What a turn is queued with, but for what each kind of wake says itself. */
type WakeTurnProps = Omit<
  Parameters<typeof BotTurnEntity.queue>[0],
  'origin' | 'sourceKey' | 'lane'
>;

/** What a wake carries over from whatever asked for it: a look, a subscription or a turn. */
export type WakeReach = Pick<WakeTurnProps, 'organizationId' | 'credentialScopes' | 'timeZone'>;

/** The bot a wake's turn is queued on. */
export type WakeBot = Pick<BotEntity, 'id' | 'provider' | 'model' | 'effort'>;

/**
 * The turn a wake queues: the bot's owner, on the bot's engine as it is now,
 * with the scopes and zone of the turn that asked to be woken.
 */
export function wakeTurnOf(reach: WakeReach, bot: WakeBot, ownerUserId: string): WakeTurnProps {
  return {
    organizationId: reach.organizationId,
    botId: bot.id,
    requestedByUserId: ownerUserId,
    provider: bot.provider,
    model: bot.model ?? botDefaultModel(bot.provider).id,
    effort: bot.effort,
    timeZone: reach.timeZone,
    credentialScopes: reach.credentialScopes,
  };
}

/** The turn a job's end queues, in the conversation of the turn that started the job. */
export function jobWakeTurnOf(
  startedBy: WakeReach & Pick<BotTurnEntity, 'conversationId'>,
  bot: WakeBot,
  ownerUserId: string,
): WakeTurnProps {
  return {
    ...wakeTurnOf(startedBy, bot, ownerUserId),
    conversationId: startedBy.conversationId,
  };
}

/** What a follow-up's look acts with: the scopes and zone of the turn that promised it. */
export function followUpReachOf(
  followUp: Pick<BotFollowUpEntity, 'organizationId' | 'credentialScopes' | 'timeZone'>,
): WakeReach {
  return {
    organizationId: followUp.organizationId,
    credentialScopes: followUp.credentialScopes,
    timeZone: followUp.timeZone ?? 'UTC',
  };
}
