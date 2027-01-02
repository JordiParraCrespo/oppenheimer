import { ChatMarker, ChatMessageActions, ChatUserMessage } from '@oppenheimer/design-system-web';
import { CornerDownRight } from '@oppenheimer/design-system-web/icons';
import type { BotMessageEntity } from '@oppenheimer/frontend-consumer';
import { CopyTextButton } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { BotMessageText } from './bot-message-text/bot-message-text';

/**
 * A message you steered into a turn while the bot worked, where the bot
 * took it: after the tool call whose result carried it, inside the bot's
 * answer, your bubble under a quiet line that says it went in mid-turn.
 */
export function BotSteerMessage({
  message,
  time,
  describeCommand,
}: {
  message: BotMessageEntity;
  time: string;
  describeCommand?: (command: string) => string | undefined;
}) {
  const { t } = useTranslation();
  return (
    <ChatMessageActions
      time={time}
      actions={<CopyTextButton text={message.content} label={t('bots.chat.copyMessage')} />}
    >
      {/* The jump mark is on the whole of it, so a jump lands on the line, which the bar stands over. */}
      <div data-slot="bot-steer" data-sent-message={message.id} className="flex flex-col items-end">
        <ChatMarker icon={<CornerDownRight aria-hidden />}>{t('bots.chat.steered')}</ChatMarker>
        <ChatUserMessage data-message-id={message.id} className="w-full">
          <BotMessageText text={message.content} describeCommand={describeCommand} />
        </ChatUserMessage>
      </div>
    </ChatMessageActions>
  );
}
