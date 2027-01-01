import type { BotMessageEntity } from '@oppenheimer/frontend-consumer';
import { dateFormatter, useLocale } from '@oppenheimer/frontend-web';
import type { BotAttachment } from '@oppenheimer/shared/schemas/bot';
import type { ReactNode } from 'react';
import { BotActivity } from './bot-activity/bot-activity';
import { BotEventLine } from './bot-event-line/bot-event-line';
import { BotSaidMessage } from './bot-said-message';
import { BotSteerMessage } from './bot-steer-message';

/**
 * One piece of the bot's answer, in the order it came: its tool calls, an
 * event's line, a message you steered in where the bot took it, or its words
 * (`BotSaidMessage`).
 */
export function BotAnswerMessage({
  message,
  live,
  images,
  onReact,
  onRetry,
  retrying,
  describeCommand,
}: {
  message: BotMessageEntity;
  /** The turn is still running, so a call with no output yet is in flight. */
  live: boolean;
  images: (attachments: readonly BotAttachment[]) => ReactNode;
  onReact?: (messageId: string, emoji: string | null) => void;
  /** Sends your last message again, offered on these words. */
  onRetry?: () => void;
  retrying: boolean;
  describeCommand?: (command: string) => string | undefined;
}) {
  const locale = useLocale();
  if (message.role === 'activity') {
    return <BotActivity steps={message.steps} live={live} />;
  }
  if (message.role === 'event') return <BotEventLine message={message} />;
  if (message.role === 'user') {
    return (
      <BotSteerMessage
        message={message}
        time={dateFormatter(locale, { timeStyle: 'short' }).format(message.createdAt)}
        describeCommand={describeCommand}
      />
    );
  }
  return (
    <BotSaidMessage
      message={message}
      images={images}
      onReact={onReact}
      onRetry={onRetry}
      retrying={retrying}
    />
  );
}
