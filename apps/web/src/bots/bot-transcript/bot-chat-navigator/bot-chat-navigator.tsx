import type { ChatTurnBlock } from '@oppenheimer/frontend-consumer';
import { ChatMessagePreview, ChatMessagesNavigator } from '@oppenheimer/frontend-web';
import { useChatPane, useChatPlace } from '../../hooks/use-chat-pane';
import { sentMessages } from './lib/sent-messages';

/**
 * Your messages to a bot as marks in the chat's margin, one for each the chat
 * has read: scrolling up into older history brings theirs. The strip stands
 * in the pane's gutter, as tall as the pane less its head's room. Your bubbles carry an id of their
 * own for it: another bot's message has a `data-message-id` too, and no mark.
 */
export function BotChatNavigator({ blocks }: { blocks: readonly ChatTurnBlock[] }) {
  const scroller = useChatPane();
  const place = useChatPlace();
  const messages = sentMessages(blocks);
  if (!scroller || !place) return null;
  return (
    <ChatMessagesNavigator
      messages={messages}
      mark="data-sent-message"
      scroller={scroller}
      atLatest={place.atLatest}
      jump={place.jump}
      className="-top-(--chat-lead) -left-7 h-[100cqh] py-(--chat-lead)"
    >
      {(id) => {
        const message = messages.find((sent) => sent.id === id);
        return message ? <ChatMessagePreview {...message} /> : null;
      }}
    </ChatMessagesNavigator>
  );
}
