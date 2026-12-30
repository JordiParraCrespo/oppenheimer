import { EmptyState } from '@oppenheimer/design-system-web';
import { useTranslation } from 'react-i18next';

/** An empty chat under the bot's face and name: only what it is there for. */
export function BotHelloLine({ name }: { name: string }) {
  const { t } = useTranslation();
  return (
    <EmptyState>
      <EmptyState.Header>
        <EmptyState.Description>{t('bots.chat.hello', { name })}</EmptyState.Description>
      </EmptyState.Header>
    </EmptyState>
  );
}
