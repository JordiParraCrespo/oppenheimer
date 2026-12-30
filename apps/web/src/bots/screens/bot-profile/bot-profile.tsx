import { SettingsTitle } from '@oppenheimer/design-system-web';
import { QueryState } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { BotProfile } from './bot-profile-settings/bot-profile-settings';
import { BotProfileSkeleton } from './bot-profile-skeleton';

/** `/bots/$botId/settings/profile`: who the bot is and where it sits in the sidebar. */
export function BotProfileScreen({ botId }: { botId: string }) {
  const { t } = useTranslation();

  return (
    <>
      <SettingsTitle title={t('bots.settings.profile.title')} />
      <QueryState>
        <QueryState.Pending>
          <BotProfileSkeleton />
        </QueryState.Pending>
        <QueryState.Error fallback={t('bots.settings.loadFailed')} />
        <QueryState.Data>
          <BotProfile botId={botId} />
        </QueryState.Data>
      </QueryState>
    </>
  );
}
