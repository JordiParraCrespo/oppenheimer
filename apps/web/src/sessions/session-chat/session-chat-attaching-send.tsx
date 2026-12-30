import type { SessionChat as Chat, SessionAgent } from '@oppenheimer/frontend-consumer';
import { usePasteSessionFile } from '@oppenheimer/frontend-consumer/react';
import type { ChatAttach } from '../lib/chat-view';
import { SessionChatSend } from './session-chat-send/session-chat-send';

/** Window 0 is the agent's: the chat is that window's. */
const AGENT_WINDOW = 0;

/**
 * The chat's send for a reader who may put files on the session's host (a
 * member on their own session): the upload is the terminal's, a file written
 * to the host with its path pasted into the agent's prompt.
 */
export function SessionChatAttachingSend({
  chat,
  agent,
  attach,
  coming,
  waitingSince,
  onOpenTerminal,
  onSent,
}: {
  chat: Chat;
  agent: SessionAgent | null;
  attach: ChatAttach;
  /** Nothing takes a message yet: the chat, or the session's terminal, is on its way. */
  coming?: boolean;
  waitingSince?: Date | null;
  onOpenTerminal?: () => void;
  onSent: () => void;
}) {
  const paste = usePasteSessionFile(attach.sessionId, AGENT_WINDOW);
  return (
    <SessionChatSend
      chat={chat}
      agent={agent}
      sessionId={attach.sessionId}
      files={attach.files}
      unsent={attach.unsent}
      upload={(file) => paste.mutateAsync(file)}
      hostCommands
      coming={coming}
      waitingSince={waitingSince}
      onOpenTerminal={onOpenTerminal}
      onSent={onSent}
    />
  );
}
