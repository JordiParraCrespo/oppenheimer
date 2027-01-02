import { type BotTurnEntity, turnDurationMs } from '@oppenheimer/frontend-consumer';
import { formatTimeAway } from '@oppenheimer/frontend-web';
import { botModelOf } from '@oppenheimer/shared/schemas/bot';
import type { TFunction } from 'i18next';
import { compactTokens, type TrailLine } from '../../lib/turn-trail';

/**
 * The words of a finished turn's trail: Stopped first when someone pressed
 * Stop, how long it worked, its model and the tokens it took; or Stopped
 * alone, or none, as its line says (`TrailLine`).
 */
export function trailMeta(
  line: TrailLine,
  turn: BotTurnEntity,
  { t, locale }: { t: TFunction; locale: string },
): string | undefined {
  if (line === 'retry') return undefined;
  if (line === 'stopped') return t('bots.chat.turn.stopped');
  const ran = turnDurationMs(turn);
  const tokens = turn.inputTokens + turn.outputTokens;
  return [
    turn.status === 'cancelled' ? t('bots.chat.turn.stopped') : null,
    ran !== null ? t('bots.chat.workedFor', { time: formatTimeAway(ran, locale) }) : null,
    botModelOf(turn.provider, turn.model)?.label ?? turn.model,
    tokens > 0 ? t('bots.chat.tokens', { count: tokens, tokens: compactTokens(tokens) }) : null,
  ]
    .filter(Boolean)
    .join(' · ');
}
