import type { SessionChat as Chat } from '@oppenheimer/frontend-consumer';
import { useChatSending } from '../hooks/use-session-chat';
import { SessionChatSent } from './session-chat-sent';

/**
 * What the reader sent that the agent's transcript has not shown yet, at the
 * chat's end, each a faded bubble where its turn will open: the agent writes a
 * prompt down only once it takes it, and the host sends the line on after,
 * so without these a message sent showed nothing for seconds. Every message
 * sent gets one, files alone and one sent into the turn under way too; the
 * turn's own bubble, or the turn going on, replaces it (`SessionChat.send`).
 */
export function SessionChatSending({ chat }: { chat: Chat }) {
  return useChatSending(chat).map((sent) => <SessionChatSent key={sent.id} sent={sent} />);
}
