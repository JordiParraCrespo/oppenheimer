import type { BotEntity } from '@oppenheimer/frontend-consumer';
import { QueryState } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { BotPanelLevel } from './bot-panel-level';
import { BotPanelTools } from './bot-panel-tools';
import { BotPanelToolsSkeleton } from './bot-panel-tools-skeleton';

/**
 * What the bot may do on its own, changed here: its approval level, each group
 * of its tools and the tools in it, the owner's rules, and what a yes left
 * standing. The level is the bot's own, so it does not wait for the rest.
 */
export function BotPanelPermissions({ bot }: { bot: BotEntity }) {
  const { t } = useTranslation();

  return (
    <>
      <BotPanelLevel bot={bot} />
      <QueryState>
        <QueryState.Pending>
          <BotPanelToolsSkeleton />
        </QueryState.Pending>
        <QueryState.Error fallback={t('bots.settings.permissions.loadFailed')} />
        <QueryState.Data>
          <BotPanelTools botId={bot.id} />
        </QueryState.Data>
      </QueryState>
    </>
  );
}
