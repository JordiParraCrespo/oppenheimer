import { ChatMessageActions } from '@oppenheimer/design-system-web';
import type { BotMessageEntity } from '@oppenheimer/frontend-consumer';
import { CopyTextButton, MessageReactButton } from '@oppenheimer/frontend-web';
import type { BotAttachment } from '@oppenheimer/shared/schemas/bot';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { BotMessageReaction } from './bot-message-reaction';
import { BotReply } from './bot-reply';
import { BotRetryButton } from './bot-retry-button';

/**
 * What the bot said, with the images it showed and your reaction under it.
 * Over its words, on hover, a bar with their time, to react to them, copy them and, where
 * `onRetry` is given, send your message again.
 */
export function BotSaidMessage({
  message,
  time,
  images,
  onReact,
  onRetry,
  retrying,
}: {
  message: BotMessageEntity;
  time: string;
  images: (attachments: readonly BotAttachment[]) => ReactNode;
  onReact?: (messageId: string, emoji: string | null) => void;
  onRetry?: () => void;
  retrying: boolean;
}) {
  const { t } = useTranslation();
  const said = (
    <div className="flex flex-col gap-3">
      {message.content ? <BotReply content={message.content} /> : null}
      {message.attachments.length > 0 ? (
        <div className="flex flex-wrap gap-1.5">{images(message.attachments)}</div>
      ) : null}
      {message.reaction ? (
        <div className="flex">
          <BotMessageReaction message={message} onReact={onReact} />
        </div>
      ) : null}
    </div>
  );
  if (!message.content.trim()) return said;

  return (
    <ChatMessageActions
      time={time}
      actions={
        <>
          {onReact ? (
            <MessageReactButton
              align="end"
              selected={message.reaction}
              onReact={(emoji) => onReact(message.id, emoji)}
            />
          ) : null}
          <CopyTextButton text={message.content.trim()} label={t('bots.chat.copyReply')} />
          {onRetry ? <BotRetryButton onRetry={onRetry} retrying={retrying} /> : null}
        </>
      }
    >
      {said}
    </ChatMessageActions>
  );
}
