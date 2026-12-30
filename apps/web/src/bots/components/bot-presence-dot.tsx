import { StatusDot, type StatusState } from '@oppenheimer/design-system-web';
import { useTranslation } from 'react-i18next';
import type { BotPresence } from '../hooks/use-bot-presence';

const DOTS = {
  working: 'running',
  connected: 'active',
  offline: 'idle',
} as const satisfies Record<BotPresence, StatusState>;

/**
 * What a bot is up to as a dot and its word, over its chat and in its panel.
 * `dotOnly` draws the dot alone, where the character beside it acts the state
 * out, and leaves the word to a screen reader.
 */
export function BotPresenceDot({
  presence,
  dotOnly = false,
}: {
  presence: BotPresence;
  dotOnly?: boolean;
}) {
  const { t } = useTranslation();
  const word = t(`bots.chat.panel.state.${presence}`);
  return (
    <StatusDot
      state={DOTS[presence]}
      density="compact"
      className={dotOnly ? 'gap-0' : 'text-operate text-fg-muted'}
      pulse={presence === 'working'}
    >
      {dotOnly ? <span className="sr-only">{word}</span> : word}
    </StatusDot>
  );
}
