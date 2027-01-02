import { IconButton } from '@oppenheimer/design-system-web';
import { Plus } from '@oppenheimer/design-system-web/icons';
import type { Ref } from 'react';
import { useTranslation } from 'react-i18next';

/** The way to a new scheduled task, which is asked for in the chat: it starts the message. */
export function BotPanelNewTask({
  ref,
  onAskInChat,
}: {
  ref?: Ref<HTMLButtonElement>;
  onAskInChat: (words: string) => void;
}) {
  const { t } = useTranslation();
  const label = t('bots.chat.panel.tasks.new');

  return (
    <IconButton
      ref={ref}
      variant="quiet"
      size="sm"
      aria-label={label}
      title={label}
      onClick={() => onAskInChat(t('bots.chat.panel.tasks.newPrompt'))}
    >
      <Plus />
    </IconButton>
  );
}
