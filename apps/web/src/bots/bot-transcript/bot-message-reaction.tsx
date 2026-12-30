import { ChatReaction } from '@oppenheimer/design-system-web';
import { useTranslation } from 'react-i18next';

/**
 * Your reaction to a message of yours or to the bot's words: tapping it takes
 * it back. Nothing where you have not reacted, or cannot.
 */
export function BotMessageReaction({
  message,
  onReact,
}: {
  message: { id: string; reaction: string | null };
  onReact?: (messageId: string, emoji: string | null) => void;
}) {
  const { t } = useTranslation();
  if (!message.reaction || !onReact) return null;
  return (
    <ChatReaction
      emoji={message.reaction}
      aria-label={t('common.chat.emoji.removeReaction', { emoji: message.reaction })}
      title={t('common.chat.emoji.removeReaction', { emoji: message.reaction })}
      onClick={() => onReact(message.id, null)}
    />
  );
}
