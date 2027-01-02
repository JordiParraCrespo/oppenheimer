import { QueryState } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { BotPanelTaskList } from './bot-panel-task-list';
import { BotPanelTasksSkeleton } from './bot-panel-tasks-skeleton';

/** The bot's scheduled tasks, run, paused, edited and deleted where they are listed. */
export function BotPanelTasks({
  botId,
  onAskInChat,
}: {
  botId: string;
  onAskInChat: (words: string) => void;
}) {
  const { t } = useTranslation();

  return (
    <QueryState>
      <QueryState.Pending>
        <BotPanelTasksSkeleton onAskInChat={onAskInChat} />
      </QueryState.Pending>
      <QueryState.Error fallback={t('bots.chat.panel.tasks.loadFailed')} />
      <QueryState.Data>
        <BotPanelTaskList botId={botId} onAskInChat={onAskInChat} />
      </QueryState.Data>
    </QueryState>
  );
}
