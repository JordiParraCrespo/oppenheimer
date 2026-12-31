import { useSuspenseBotMemory } from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { BotMemoryCard } from '../../../../components/bot-memory-card';
import { useUnsavedMemory } from './hooks/use-unsaved-memory';

/** The memory's cover once its facts are read: how many there are, or that some changes are not saved. */
export function BotPanelMemoryCount({ botId, onOpen }: { botId: string; onOpen: () => void }) {
  const { t } = useTranslation();
  const { data: facts, error } = useSuspenseBotMemory(botId);
  return (
    <>
      <BotMemoryCard facts={facts} unsaved={useUnsavedMemory(botId, facts)} onClick={onOpen} />
      <ErrorAlert
        className="order-last col-span-full"
        error={error}
        fallback={t('bots.settings.memory.loadFailed')}
      />
    </>
  );
}
