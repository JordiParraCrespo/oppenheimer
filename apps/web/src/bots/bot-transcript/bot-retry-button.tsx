import { IconButton } from '@oppenheimer/design-system-web';
import { RotateCcw } from '@oppenheimer/design-system-web/icons';
import { useTranslation } from 'react-i18next';

/** Sends your last message again, from the newest turn's words or its trail. */
export function BotRetryButton({ onRetry, retrying }: { onRetry: () => void; retrying: boolean }) {
  const { t } = useTranslation();
  return (
    <IconButton
      size="xs"
      shape="square"
      aria-label={t('bots.chat.retry')}
      title={t('bots.chat.retry')}
      disabled={retrying}
      onClick={onRetry}
    >
      <RotateCcw aria-hidden />
    </IconButton>
  );
}
