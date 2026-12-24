import { SettingsTitle } from '@oppenheimer/design-system-web';
import { QueryState } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { BotHomeHost } from './bot-home-host-settings/bot-home-host-settings';
import { BotHomeHostSkeleton } from './bot-home-host-skeleton';

/**
 * `/bots/$botId/settings/home-host`: where the bot's coding sessions start
 * when no machine is named, and whether its turns run there, in its home.
 */
export function BotHomeHostScreen({ botId }: { botId: string }) {
  const { t } = useTranslation();

  return (
    <>
      <SettingsTitle title={t('bots.settings.homeHost.title')} />
      <QueryState>
        <QueryState.Pending>
          <BotHomeHostSkeleton />
        </QueryState.Pending>
        <QueryState.Error fallback={t('bots.settings.homeHost.hostsFailed')} />
        <QueryState.Data>
          <BotHomeHost botId={botId} />
        </QueryState.Data>
      </QueryState>
    </>
  );
}
