import type { SessionChat as Chat, SessionFirstTask } from '@oppenheimer/frontend-consumer';
import { useChatTurn } from '../../hooks/use-session-chat';
import type { ChatStart } from '../../lib/chat-view';
import { asSent, startTurn } from '../lib/start-turn';
import { ChatTurn } from './chat-turn';

/**
 * One turn of a session's chat, subscribed to that turn alone: a line the
 * agent writes redraws the turn it lands in, never the forty above it.
 */
export function SessionChatTurn({
  chat,
  id,
  found = false,
  timed = false,
  start = null,
  sent = null,
}: {
  chat: Chat;
  id: string;
  /** The find is on a match in this turn: it opens, so the match is drawn. */
  found?: boolean;
  /** Its agent stamps each line when it was written, so the turn's speed holds. */
  timed?: boolean;
  /** The start this turn stands for, while the agent has written none. */
  start?: ChatStart | null;
  /** What was sent, when this turn took a start's place (`asSent`). */
  sent?: SessionFirstTask | null;
}) {
  const written = useChatTurn(chat, id);
  const turn = start ? startTurn(start) : written && asSent(written, sent);
  return turn ? <ChatTurn turn={turn} found={found} timed={timed} start={start} /> : null;
}
