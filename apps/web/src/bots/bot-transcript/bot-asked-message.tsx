import { ChatMessageActions, ChatReaction, ChatUserMessage } from '@oppenheimer/design-system-web';
import type { BotMessageEntity } from '@oppenheimer/frontend-consumer';
import {
  CopyTextButton,
  dateFormatter,
  MessageReactButton,
  useLocale,
} from '@oppenheimer/frontend-web';
import type { BotAttachment } from '@oppenheimer/shared/schemas/bot';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { BotEventLine } from './bot-event-line/bot-event-line';
import { BotMessageReaction } from './bot-message-reaction';
import { BotMessageText } from './bot-message-text/bot-message-text';

/**
 * What opened a turn: an event's line, or your message as a bubble on the
 * right, its time, reactions and copy on the bar that floats over it on
 * hover, the images it carried above it. A reaction sits on the bubble's lower edge: the bot's own (its `react`
 * tool), which is the bot's to take back, beside yours.
 */
export function BotAskedMessage({
  message,
  images,
  onReact,
  describeCommand,
}: {
  message: BotMessageEntity;
  images: (attachments: readonly BotAttachment[]) => ReactNode;
  onReact?: (messageId: string, emoji: string | null) => void;
  describeCommand?: (command: string) => string | undefined;
}) {
  const { t } = useTranslation();
  const locale = useLocale();
  if (message.role === 'event') return <BotEventLine message={message} />;

  return (
    <ChatMessageActions
      time={dateFormatter(locale, { timeStyle: 'short' }).format(message.createdAt)}
      actions={
        <>
          {onReact ? (
            <MessageReactButton
              align="end"
              selected={message.reaction}
              onReact={(emoji) => onReact(message.id, emoji)}
            />
          ) : null}
          {message.content ? (
            <CopyTextButton text={message.content} label={t('bots.chat.copyMessage')} />
          ) : null}
        </>
      }
    >
      <ChatUserMessage
        data-message-id={message.id}
        data-sent-message={message.id}
        reaction={
          message.botReaction || (message.reaction && onReact) ? (
            <span className="flex gap-1">
              {message.botReaction ? (
                <ChatReaction
                  emoji={message.botReaction}
                  aria-label={t('bots.chat.botReacted', { emoji: message.botReaction })}
                  title={t('bots.chat.botReacted', { emoji: message.botReaction })}
                />
              ) : null}
              <BotMessageReaction message={message} onReact={onReact} />
            </span>
          ) : undefined
        }
        attachments={message.attachments.length > 0 ? images(message.attachments) : undefined}
      >
        {message.content ? (
          <BotMessageText text={message.content} describeCommand={describeCommand} />
        ) : null}
      </ChatUserMessage>
    </ChatMessageActions>
  );
}
