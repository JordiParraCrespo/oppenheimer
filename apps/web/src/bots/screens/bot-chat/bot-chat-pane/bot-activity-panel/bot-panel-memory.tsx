import { QueryState } from '@oppenheimer/frontend-web';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { BotMemoryCard } from '../../../../components/bot-memory-card';
import { BotPanelMemoryCount } from './bot-panel-memory-count';

/** How much the bot remembers, on the way to it, which is there whether or not it could be counted. */
export function BotPanelMemory({ botId }: { botId: string }) {
  const { t } = useTranslation();
  const link = <Link to="/bots/$botId/settings/memory" params={{ botId }} />;

  return (
    <QueryState>
      <QueryState.Pending>
        <BotMemoryCard render={link} />
      </QueryState.Pending>
      <QueryState.Error>
        {() => <BotMemoryCard render={link} caption={t('bots.settings.memory.loadFailed')} />}
      </QueryState.Error>
      <QueryState.Data>
        <BotPanelMemoryCount botId={botId} link={link} />
      </QueryState.Data>
    </QueryState>
  );
}
