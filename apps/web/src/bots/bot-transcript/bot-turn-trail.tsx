import { MessageTrail } from '@oppenheimer/design-system-web';
import type { BotTurnEntity } from '@oppenheimer/frontend-consumer';
import { useLocale } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import type { TrailLine } from '../lib/turn-trail';
import { BotRetryButton } from './bot-retry-button';
import { trailMeta } from './lib/trail-meta';

/** A trail with no words is shown only while the turn is hovered or holds focus. */
const ON_HOVER =
  'opacity-0 transition-opacity duration-fast group-hover/turn:opacity-100 group-focus-within/turn:opacity-100';

/**
 * The line under an ended turn: Retry on the newest one (a failed one offers
 * it in `BotTurnFailure` instead), and the words `line` allows (`trailMeta`).
 * Reacting to what the bot said and copying it are on the words themselves
 * (`BotSaidMessage`).
 */
export function BotTurnTrail({
  turn,
  line,
  onRetry,
  retrying,
}: {
  turn: BotTurnEntity;
  line: TrailLine;
  onRetry?: () => void;
  retrying: boolean;
}) {
  const { t } = useTranslation();
  const locale = useLocale();

  return (
    <MessageTrail
      className={line === 'retry' ? ON_HOVER : undefined}
      actions={
        onRetry && turn.status !== 'failed' ? (
          <BotRetryButton onRetry={onRetry} retrying={retrying} />
        ) : null
      }
      meta={trailMeta(line, turn, { t, locale })}
    />
  );
}
