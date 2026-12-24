import { useBotsById, useSessions } from '@oppenheimer/frontend-consumer/react';
import { CODING_AGENTS } from '@oppenheimer/shared/agents';
import { useTranslation } from 'react-i18next';
import type { KeptSideItem, SideItem } from '../../../lib/side-pane';
import type { useSideWindows } from './use-side-windows';

/**
 * What a side pane's tab is called: the session's or the bot's own name, the
 * agent a window runs (`agentIn`), or what the preview is. `kept` is what this
 * device keeps open, whose bots are read by id: the side-bot picker can open
 * one past the walk of every bot.
 */
export function useSideTabName(
  kept: readonly KeptSideItem[],
  agentIn: ReturnType<typeof useSideWindows>['agentIn'],
): (item: SideItem) => string {
  const { t } = useTranslation();
  const { data: sessionNames } = useSessions({
    select: (sessions) => new Map(sessions.map((one) => [one.id, one.name])),
  });
  const bots = useBotsById(kept.flatMap((item) => (item.kind === 'bot' ? [item.botId] : [])));

  return (item) => {
    switch (item.kind) {
      case 'terminal': {
        const agent = agentIn(item.window);
        return agent
          ? t('sessions.side.agent.name', { agent: CODING_AGENTS[agent].label, index: item.window })
          : t('sessions.side.terminal.name', { index: item.window });
      }
      case 'session':
        return sessionNames?.get(item.sessionId) ?? t('sessions.side.launcher.session');
      case 'bot':
        return bots.get(item.botId)?.name ?? t('sessions.side.launcher.bot');
      case 'preview':
        return t(`sessions.preview.${item.tab}`);
    }
  };
}
