import { ChatTranscript } from '@oppenheimer/design-system-web';
import { LoaderIcon } from '@oppenheimer/design-system-web/icons';
import {
  type SessionChat as Chat,
  type SessionAgent,
  writingIsTimed,
} from '@oppenheimer/frontend-consumer';
import { useTranslation } from 'react-i18next';
import type { ChatStart } from '../lib/chat-view';
import { CommandTailContext } from './hooks/use-command-tail';
import { SessionChatActivity } from './session-chat-activity';
import { SessionChatLoading } from './session-chat-loading';
import { SessionChatPlaceholder } from './session-chat-placeholder';
import { SessionChatSending } from './session-chat-sending';
import { SessionChatTurn } from './session-chat-turn/session-chat-turn';

/** The start's own turn, until the agent's first one takes its place. */
const STARTING = 'starting';

/**
 * What the chat's column holds: a line while the history is still arriving, an
 * empty conversation, a session just started (`ChatStart`), or the turns
 * drawn, under a spinner while there are earlier ones, with what is being sent
 * and what the agent is doing after them.
 */
export function SessionChatConversation({
  chat,
  agent,
  loading,
  start,
  empty,
  first,
  shown,
  earlier,
  older,
  found,
}: {
  chat: Chat;
  agent: SessionAgent | null;
  loading: boolean;
  /** The start the first turn follows; null for a session that was already up. */
  start: ChatStart | null;
  /** No turn and nothing on its way. */
  empty: boolean;
  /** How many turns the chat holds above the ones drawn. */
  first: number;
  /** The turns drawn (`useDrawnTurns`). */
  shown: readonly string[];
  /** The spinner's ref: reaching it draws the turns above. */
  earlier: (element: HTMLElement | null) => void;
  /** Whether the host holds turns before the first one the chat holds. */
  older: ReturnType<Chat['snapshot']>['older'];
  /** The turn the find is on. */
  found: string | null;
}) {
  const { t } = useTranslation();
  // A start in hand, with nothing of the conversation written yet.
  const starting = start !== null && shown.length === 0;
  if (starting && !start.task && loading) {
    return (
      <SessionChatPlaceholder agent={agent} title={t('sessions.provisioning.title')}>
        {start.line}
      </SessionChatPlaceholder>
    );
  }
  const drawsStart = starting && start.task !== null;
  // The history is still arriving: the conversation is drawn once it has, at
  // its end, so until then the column says so.
  if (loading && !drawsStart) return <SessionChatLoading agent={agent} />;
  if (empty && !drawsStart) {
    return (
      <SessionChatPlaceholder agent={agent} title={t('sessions.chat.empty.title')}>
        {t('sessions.chat.empty.description')}
      </SessionChatPlaceholder>
    );
  }
  const turns = drawsStart ? [STARTING] : shown;
  // The first turn takes the start's place on the page, not only on the
  // screen: what the person sent stays where it stands.
  const inStartsPlace = start?.task && first === 0 ? turns[0] : null;
  return (
    <CommandTailContext.Provider value={chat}>
      <ChatTranscript className="max-w-none">
        {first > 0 || older !== 'none' ? (
          // Keyed by what is left above it and whether a page is
          // coming, so a spinner still in view once a page is drawn,
          // or once a reconnect let a page asked for go, is a new
          // one, seen afresh.
          <div
            key={`${first}:${older}`}
            ref={earlier}
            role="status"
            aria-label={t('sessions.chat.earlier')}
            className="flex justify-center py-2"
          >
            <LoaderIcon aria-hidden className="size-4 text-fg-subtle motion-safe:animate-spin" />
          </div>
        ) : null}
        {turns.map((id) => (
          <SessionChatTurn
            key={id === inStartsPlace ? STARTING : id}
            chat={chat}
            id={id}
            found={found === id}
            timed={writingIsTimed(agent)}
            start={drawsStart ? start : null}
          />
        ))}
        <SessionChatSending chat={chat} />
        <SessionChatActivity chat={chat} />
      </ChatTranscript>
    </CommandTailContext.Provider>
  );
}
