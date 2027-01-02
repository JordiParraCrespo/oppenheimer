import type { BotToolSetting } from '@oppenheimer/frontend-consumer';
import type { BotToolDecision } from '@oppenheimer/shared/schemas/bot';
import type { TFunction } from 'i18next';

/**
 * What a group's three choices cannot say of it: that its tools are set one by
 * one, or that on Allow some of them still ask every time.
 */
export function toolGroupNote(
  decision: BotToolDecision | null,
  tools: readonly BotToolSetting[],
  t: TFunction,
): string | undefined {
  if (decision === null) return t('bots.chat.panel.toolByTool');
  if (decision !== 'allow') return undefined;
  const asking = tools.filter((tool) => tool.perCallOnly && tool.decision === 'ask').length;
  return asking > 0 ? t('bots.chat.panel.stillAsking', { count: asking }) : undefined;
}
