import type { SessionChat as Chat } from '@oppenheimer/frontend-consumer';
import { ChatTurn } from '../components/chat-turn';
import { useChatTurn } from '../hooks/use-session-chat';

/**
 * One turn of a session's chat, subscribed to that turn alone: a line the
 * agent writes redraws the turn it lands in, never the forty above it.
 */
export function SessionChatTurn({
  chat,
  id,
  found = false,
  timed = false,
}: {
  chat: Chat;
  id: string;
  /** The find is on a match in this turn: it opens, so the match is drawn. */
  found?: boolean;
  /** Its agent stamps each line when it was written, so the turn's speed holds. */
  timed?: boolean;
}) {
  const turn = useChatTurn(chat, id);
  return turn ? <ChatTurn turn={turn} found={found} timed={timed} /> : null;
}
