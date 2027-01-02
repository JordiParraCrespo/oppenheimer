import { Button } from '@oppenheimer/design-system-web';
import { ErrorAlert, QueryState } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { BotMemoryCard } from '../../../../components/bot-memory-card';
import { BotPanelMemoryCount } from './bot-panel-memory-count';

/** The cover that opens what the bot remembers beside the chat. It is there whether or not it could be counted. */
export function BotPanelMemory({ botId, onOpen }: { botId: string; onOpen: () => void }) {
  const { t } = useTranslation();

  return (
    <QueryState>
      <QueryState.Pending>
        <BotMemoryCard onClick={onOpen} aria-busy />
      </QueryState.Pending>
      <QueryState.Error>
        {(error, retry) => (
          <>
            <BotMemoryCard onClick={onOpen} />
            <ErrorAlert
              className="order-last col-span-full"
              error={error}
              fallback={t('bots.settings.memory.loadFailed')}
              action={
                <Button variant="ghost" size="sm" onClick={retry}>
                  {t('common.retry')}
                </Button>
              }
            />
          </>
        )}
      </QueryState.Error>
      <QueryState.Data>
        <BotPanelMemoryCount botId={botId} onOpen={onOpen} />
      </QueryState.Data>
    </QueryState>
  );
}
