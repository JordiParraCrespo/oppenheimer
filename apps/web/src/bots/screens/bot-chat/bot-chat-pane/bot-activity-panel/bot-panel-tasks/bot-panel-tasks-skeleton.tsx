import { ActivityPanelSection, Skeleton } from '@oppenheimer/design-system-web';
import { useTranslation } from 'react-i18next';
import { BotPanelNewTask } from './bot-panel-new-task';

/** One task before they answer: its tile, its name and when it runs. */
export function BotPanelTasksSkeleton({ onAskInChat }: { onAskInChat: (words: string) => void }) {
  const { t } = useTranslation();
  return (
    <ActivityPanelSection
      aria-busy
      label={t('bots.chat.panel.tasks.title')}
      action={<BotPanelNewTask onAskInChat={onAskInChat} />}
    >
      <div aria-hidden className="flex items-center gap-3 px-1 py-2">
        <Skeleton shape="sm" className="size-9 shrink-0" />
        <div className="flex flex-1 flex-col gap-2">
          <Skeleton shape="sm" className="h-3.5 w-2/5" />
          <Skeleton shape="sm" className="h-3 w-3/5" />
        </div>
      </div>
    </ActivityPanelSection>
  );
}
