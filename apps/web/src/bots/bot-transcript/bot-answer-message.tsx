import type { BotMessageEntity } from '@oppenheimer/frontend-consumer';
import { dateFormatter, useLocale } from '@oppenheimer/frontend-web';
import type { BotAttachment } from '@oppenheimer/shared/schemas/bot';
import type { ReactNode } from 'react';
import { BotActivity } from './bot-activity/bot-activity';
import { BotEventLine } from './bot-event-line/bot-event-line';
import { BotMessageReaction } from './bot-message-reaction';
import { BotReply } from './bot-reply';
import { BotSteerMessage } from './bot-steer-message';

/**
 * One piece of the bot's answer, in the order it came: its tool calls, an
 * event's line, a message you steered in where the bot took it, or its words,
 * with the images it showed and your reaction under them.
 */
export function BotAnswerMessage({
  message,
  live,
  named,
  images,
  onReact,
  describeCommand,
}: {
  message: BotMessageEntity;
  /** The turn is still running, so a call with no output yet is in flight. */
  live: boolean;
  /** The sessions the turn's own line already names. */
  named?: readonly string[];
  images: (attachments: readonly BotAttachment[]) => ReactNode;
  onReact?: (messageId: string, emoji: string | null) => void;
  describeCommand?: (command: string) => string | undefined;
}) {
  const locale = useLocale();
  if (message.role === 'activity') {
    return <BotActivity steps={message.steps} live={live} named={named} />;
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
  if (message.attachments.length === 0 && !message.reaction) {
    return <BotReply content={message.content} />;
  }
  return (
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
}
