import { ActivityPanelSection, ActivityPanelText } from '@oppenheimer/design-system-web';
import { useSuspenseBotRoutines } from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert, LoadMore } from '@oppenheimer/frontend-web';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BotPanelNewTask } from './bot-panel-new-task';
import { BotPanelTask } from './bot-panel-task';

/**
 * Every scheduled task, oldest first, so pausing one leaves it in its place.
 * One is open at a time.
 */
export function BotPanelTaskList({
  botId,
  onAskInChat,
}: {
  botId: string;
  onAskInChat: (words: string) => void;
}) {
  const { t } = useTranslation();
  const tasks = useSuspenseBotRoutines(botId);
  const [openId, setOpenId] = useState<string | null>(null);
  const add = useRef<HTMLButtonElement>(null);

  return (
    <ActivityPanelSection
      label={
        tasks.total > 0
          ? t('bots.chat.panel.tasks.count', { count: tasks.total })
          : t('bots.chat.panel.tasks.title')
      }
      action={<BotPanelNewTask ref={add} onAskInChat={onAskInChat} />}
    >
      <ErrorAlert error={tasks.error} fallback={t('bots.chat.panel.tasks.loadFailed')} />
      {tasks.rows.length === 0 ? (
        <ActivityPanelText>{t('bots.chat.panel.tasks.empty')}</ActivityPanelText>
      ) : null}
      {tasks.rows.map((task) => (
        <BotPanelTask
          key={task.id}
          task={task}
          open={task.id === openId}
          onOpenChange={(open) => setOpenId(open ? task.id : null)}
          onDeleted={() => add.current?.focus()}
          onAskInChat={onAskInChat}
        />
      ))}
      <LoadMore
        list={tasks}
        label={t('bots.chat.panel.tasks.more')}
        pendingLabel={t('bots.chat.panel.tasks.loadingMore')}
        failedFallback={t('bots.chat.panel.tasks.loadFailed')}
      />
    </ActivityPanelSection>
  );
}
