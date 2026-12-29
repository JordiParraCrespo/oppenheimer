import type { SessionChat as Chat } from '@oppenheimer/frontend-consumer';
import { ChatMessagePreview } from '@oppenheimer/frontend-web';
import { useChatTurn } from '../../hooks/use-session-chat';
import { replyOf } from './lib/chat-messages';

/** One message of a session's in the navigator's card. */
export function SessionChatPreview({ chat, id }: { chat: Chat; id: string }) {
  const turn = useChatTurn(chat, id);
  if (!turn?.prompt) return null;
  return (
    <ChatMessagePreview text={turn.prompt.text} reply={replyOf(turn)} working={turn.working} />
  );
}
