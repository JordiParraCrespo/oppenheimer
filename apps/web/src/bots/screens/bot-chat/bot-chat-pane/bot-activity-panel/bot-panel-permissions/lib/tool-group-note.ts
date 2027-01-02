import type { BotToolGroupTools } from '@oppenheimer/frontend-consumer';
import type { BotPermission, BotToolDecision } from '@oppenheimer/shared/schemas/bot';
import type { TFunction } from 'i18next';

/**
 * What a group's three choices cannot say of it: that its tools are set one by
 * one, that on Allow some of them still ask, or that its Ask is only Auto's
 * default, where a reviewer may let a call run without a card.
 */
export function toolGroupNote(
  decision: BotToolDecision | null,
  { set, stillAsking }: Pick<BotToolGroupTools, 'set' | 'stillAsking'>,
  preset: BotPermission,
  t: TFunction,
): string | undefined {
  if (decision === null) return t('bots.chat.panel.toolByTool');
  if (decision === 'ask' && set === null && preset === 'auto') {
    return t('bots.chat.panel.followsAuto');
  }
  return decision === 'allow' && stillAsking > 0
    ? t('bots.chat.panel.stillAsking', { count: stillAsking })
    : undefined;
}
