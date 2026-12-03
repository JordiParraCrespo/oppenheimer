import {
  BotAvatar,
  type BotFaceSpec,
  ChatErrorBanner,
  ChatUserMessage,
} from '@oppenheimer/design-system-web';
import type { BotGroupChatLineEntity } from '@oppenheimer/frontend-consumer';
import { useTranslation } from 'react-i18next';
import { BotMessageText } from '@/features/bots/components/bot-message-text';
import { BotReply } from '@/features/bots/components/bot-reply';

/** Who wrote a bot's line, as the room draws it; null for a bot deleted since. */
export interface GroupChatLineAuthor {
  name: string;
  initials: string;
  face: BotFaceSpec;
}

/**
 * One line of a group chat. The person's is a bubble on the right, as in a
 * bot's chat; a bot's opens with its face on its colour and its name, then
 * its Markdown as a bot's reply is drawn. A turn that could not answer is
 * the chat's failure banner under the name, what went wrong in its details.
 * A bot deleted since is a removed bot, its words kept.
 */
export function GroupChatLine({
  line,
  author,
  time,
}: {
  line: BotGroupChatLineEntity;
  /** The bot that wrote it; null when it is the person's, or the bot is gone. */
  author: GroupChatLineAuthor | null;
  /** When it was written, as the room says it ("09:12"). */
  time: string;
}) {
  const { t } = useTranslation();
  if (line.author === 'owner') {
    return (
      <ChatUserMessage tone="wash" data-line-id={line.id} time={time}>
        <BotMessageText text={line.content} />
      </ChatUserMessage>
    );
  }
  const name = author?.name ?? t('bots.groupChat.room.removedBot');
  return (
    <div data-line-id={line.id} data-kind={line.kind} className="group/turn flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <BotAvatar option={{ initials: author?.initials ?? '?' }} size={20} face={author?.face} />
        <span className="text-sm font-medium text-fg">{name}</span>
        <span className="figures font-mono text-micro text-fg-subtle">{time}</span>
      </div>
      {line.kind === 'failure' ? (
        <ChatErrorBanner
          title={t('bots.groupChat.room.failed', { name })}
          labels={{ details: t('bots.chat.errorDetails'), less: t('bots.chat.errorLess') }}
        >
          {line.content || t('bots.chat.failedUnknown')}
        </ChatErrorBanner>
      ) : (
        <BotReply content={line.content} />
      )}
    </div>
  );
}
