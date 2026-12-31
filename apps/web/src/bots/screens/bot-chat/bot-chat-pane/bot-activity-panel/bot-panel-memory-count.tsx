import { useSuspenseBotMemory } from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert } from '@oppenheimer/frontend-web';
import type { ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { BotMemoryCard } from '../../../../components/bot-memory-card';

/** The memory's cover once its facts are read. */
export function BotPanelMemoryCount({ botId, link }: { botId: string; link: ReactElement }) {
  const { t } = useTranslation();
  const { data: facts, error } = useSuspenseBotMemory(botId);
  return (
    <>
      <BotMemoryCard facts={facts} render={link} />
      <ErrorAlert
        className="order-last col-span-full"
        error={error}
        fallback={t('bots.settings.memory.loadFailed')}
      />
    </>
  );
}
