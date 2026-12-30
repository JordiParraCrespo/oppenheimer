import { useSuspenseBotMemory } from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { BotPanelMemoryRow } from './bot-panel-memory-row';

/** How much the bot remembers, on the way to it. */
export function BotPanelMemory({ botId }: { botId: string }) {
  const { t } = useTranslation();
  const { data: facts, error } = useSuspenseBotMemory(botId);
  return (
    <>
      <ErrorAlert error={error} fallback={t('bots.settings.memory.loadFailed')} />
      <BotPanelMemoryRow botId={botId} note={t('bots.chat.file.facts', { count: facts.length })} />
    </>
  );
}
