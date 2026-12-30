import { useStickToBottom } from '@oppenheimer/design-system-web';
import type { SessionChat as Chat, SessionAgent } from '@oppenheimer/frontend-consumer';
import { useRef } from 'react';
import { TerminalColumn } from '../components/terminal-column';
import { ToLatestChip } from '../components/to-latest-chip';
import {
  useChatLoading,
  useChatOlder,
  useChatSending,
  useChatTurnIds,
} from '../hooks/use-session-chat';
import type { ChatAttach, ChatStart } from '../lib/chat-view';
import { useChatFind } from './hooks/use-chat-find';
import { useDrawnTurns } from './hooks/use-drawn-turns';
import { useKeptPlace } from './hooks/use-kept-place';
import { SessionChatAttachingSend } from './session-chat-attaching-send';
import { SessionChatConversation } from './session-chat-conversation';
import { SessionChatFind } from './session-chat-find';
import { SessionChatNavigator } from './session-chat-navigator/session-chat-navigator';
import { SessionChatSend } from './session-chat-send/session-chat-send';

/**
 * A Claude Code session read as a chat (0.7): the conversation off the
 * agent's own transcript, turn by turn, kept at its newest turn while the
 * reader is there. The composer types through the chat into the session's
 * PTY (`SessionChat.send`, `.interrupt`), so the chat never drives the agent
 * any way the terminal could not. It can be spoken as well as typed: the
 * workspace's dictation, spelling the files the agent touched as written.
 * With `attach` (a member's own session), a message carries files too: they
 * go to the host and into the agent's prompt ahead of its words. A long
 * conversation draws its latest turns, and the earlier ones above as the reader
 * nears the first, drawn without moving what they are on (`useDrawnTurns`); one
 * who leaves the session up there comes back to the same turn (`useKeptPlace`).
 * It scrolls the whole pane, its scrollbar at the pane's edge, and its turns
 * and composer stand in the terminal grid's `TerminalColumn`, so Terminal /
 * Chat moves neither edge of the text. While the agent works, its own word
 * for the moment, off the terminal's spinner, closes the column
 * (`SessionChatActivity`). Ctrl+F (⌘F) opens a find over the conversation
 * the chat holds (`SessionChatFind`): a match in a turn not drawn draws it,
 * a match in a folded turn opens it, and the chat scrolls to it, the matches
 * painted in the words (`useChatFindHighlights`). In a pane with a margin to
 * spare, the messages stand there as marks to jump by (`SessionChatNavigator`).
 */
export function SessionChat({
  chat,
  agent,
  readOnly,
  sessionId,
  attach,
  coming = false,
  isDown = false,
  start = null,
  waitingSince,
  onOpenTerminal,
}: {
  chat: Chat;
  /** Whose conversation it is; none where the reader is not told (a guest on a share). */
  agent: SessionAgent | null;
  readOnly: boolean;
  /**
   * The reader's own session, which what they write and do not send is kept
   * for; with `attach` it is `attach`'s, and a guest has none.
   */
  sessionId?: string;
  attach?: ChatAttach;
  /** The host has not sent the chat yet: its start stands in the conversation's place, or the ghost of its turns. */
  coming?: boolean;
  /** The session has no terminal to type into, while a kept conversation is read: a message is held back. */
  isDown?: boolean;
  /** The session was started a moment ago: drawn until its first turn comes. */
  start?: ChatStart | null;
  /** Since when the host says the agent waits on the person; null while it does not. */
  waitingSince?: Date | null;
  /** Shows the session's terminal, where Claude Code's review of a drafted report opens. */
  onOpenTerminal?: () => void;
}) {
  // The ids alone: each turn subscribes to its own record, so a line the
  // agent writes redraws the turn it lands in and not the list.
  const ids = useChatTurnIds(chat);
  const loading = useChatLoading(chat) || coming;
  const older = useChatOlder(chat);
  // Only whether there is any: a first message has no turn to stand under.
  const sending = useChatSending(chat).length > 0;
  const { scroller, content, leave, jump, atLatest, toLatest } = useStickToBottom();
  const turns = useDrawnTurns({ chat, ids, atLatest, scroller });

  useKeptPlace({ chat, scroller, atLatest, jump });

  const root = useRef<HTMLDivElement>(null);
  const { find, found, input, onFind, close } = useChatFind({
    root,
    scroller,
    leave,
    // A hit above the drawn window draws from its turn.
    draw: turns.drawFrom,
  });

  return (
    <div ref={root} className="relative flex size-full flex-col">
      {find ? (
        <div className="absolute top-2 right-4 z-10">
          <SessionChatFind chat={chat} inputRef={input} onFind={onFind} onClose={close} />
        </div>
      ) : null}
      <div className="relative flex min-h-0 flex-1 flex-col">
        {/* No scroll anchoring: the turns that leave the top as the drawn
            window follows the end would move the reader up, and the follow
            takes any move up as the reader leaving the end. The chat keeps
            its place itself (`keepingPlace`, the held window). */}
        <div
          ref={scroller}
          tabIndex={-1}
          // The pane's width, so a wheel over the empty sides of a wide pane
          // scrolls too. The gutter on both sides keeps the turns centred over
          // the composer, which has no scrollbar; a phone keeps the width.
          className="@container-[size] scrollbar-strong min-h-0 flex-1 overflow-y-auto pt-6 pb-4 outline-none [overflow-anchor:none] md:[scrollbar-gutter:stable_both-edges]"
        >
          <SessionChatNavigator
            chat={chat}
            scroller={scroller}
            atLatest={atLatest}
            draw={turns.drawFrom}
            jump={jump}
          />
          <TerminalColumn ref={content} className="flex min-h-full flex-col">
            <SessionChatConversation
              chat={chat}
              agent={agent}
              loading={loading}
              start={start}
              empty={ids.length === 0 && !sending}
              first={turns.first}
              shown={turns.shown}
              earlier={turns.earlier}
              older={older}
              found={found}
            />
          </TerminalColumn>
        </div>
        {atLatest ? null : <ToLatestChip onClick={toLatest} />}
      </div>
      {readOnly ? null : (
        <TerminalColumn className="pb-3">
          {attach ? (
            <SessionChatAttachingSend
              chat={chat}
              agent={agent}
              attach={attach}
              coming={coming || isDown}
              waitingSince={waitingSince}
              onOpenTerminal={onOpenTerminal}
              onSent={toLatest}
            />
          ) : (
            <SessionChatSend
              chat={chat}
              agent={agent}
              sessionId={sessionId}
              onOpenTerminal={onOpenTerminal}
              onSent={toLatest}
            />
          )}
        </TerminalColumn>
      )}
    </div>
  );
}
