import type { BotToolGroupTools } from '@oppenheimer/frontend-consumer';
import type { BotToolDecision } from '@oppenheimer/shared/schemas/bot';
import type { TFunction } from 'i18next';

/**
 * What a group's three choices cannot say of it: that its tools are set one by
 * one, that its Ask is only Auto's default, where a reviewer may let a call run
 * without a card, or that on Allow some of its tools still ask or are Auto's.
 */
export function toolGroupNote(
  decision: BotToolDecision | null,
  { set, tools, stillAsking, leftToAuto }: BotToolGroupTools,
  t: TFunction,
): string | undefined {
  if (decision === null) return t('bots.chat.panel.toolByTool');
  if (decision === 'ask' && set === null && tools.some((tool) => tool.reviewed)) {
    return tools.some((tool) => tool.set === 'ask')
      ? t('bots.chat.panel.toolByTool')
      : t('bots.chat.panel.followsAuto');
  }
  if (decision !== 'allow') return undefined;
  if (stillAsking > 0) return t('bots.chat.panel.stillAsking', { count: stillAsking });
  return leftToAuto > 0 ? t('bots.chat.panel.leftToAuto', { count: leftToAuto }) : undefined;
}
