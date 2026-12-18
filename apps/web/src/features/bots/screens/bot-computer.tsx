import { SettingsTitle } from '@oppenheimer/design-system-web';
import { QueryState } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { BotComputerSkeleton } from '@/features/bots/components/bot-computer-skeleton';
import { BotComputer } from '@/features/bots/sections/bot-computer';

/**
 * `/bots/$botId/settings/computer`: what the bot keeps in its home on its
 * host and the jobs it started there, read off the host when the page opens.
 */
export function BotComputerScreen({ botId }: { botId: string }) {
  const { t } = useTranslation();

  return (
    <>
      <SettingsTitle title={t('bots.settings.computer.title')} />
      <QueryState>
        <QueryState.Pending>
          <BotComputerSkeleton />
        </QueryState.Pending>
        <QueryState.Error fallback={t('bots.settings.computer.failed')} />
        <QueryState.Data>
          <BotComputer botId={botId} />
        </QueryState.Data>
      </QueryState>
    </>
  );
}
