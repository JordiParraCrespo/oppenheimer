import {
  AgentMark,
  ChatTranscript,
  ClaudeCodeMascot,
  EmptyState,
} from '@oppenheimer/design-system-web';
import { LoaderIcon } from '@oppenheimer/design-system-web/icons';
import {
  type SessionChat as Chat,
  type SessionAgent,
  writingIsTimed,
} from '@oppenheimer/frontend-consumer';
import { useTranslation } from 'react-i18next';
import { CommandTailContext } from './hooks/use-command-tail';
import { SessionChatActivity } from './session-chat-activity';
import { SessionChatLoading } from './session-chat-loading';
import { SessionChatSending } from './session-chat-sending';
import { SessionChatStart } from './session-chat-start';
import { SessionChatTurn } from './session-chat-turn/session-chat-turn';

/**
 * What the chat's column holds: a line while the history is still arriving,
 * an empty conversation, or the turns drawn, under a spinner while there are
 * earlier ones, with what is being sent and what the agent is doing after them.
 * A Claude Code conversation opens as its terminal does (`SessionChatStart`):
 * at the first turn only, so not while there are turns above.
 */
export function SessionChatConversation({
  chat,
  agent,
  loading,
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
  const hasMascot = agent === 'claude-code';
  const hasEarlier = first > 0 || older !== 'none';
  const opens = hasMascot && !hasEarlier;
  // The history is still arriving: the conversation is drawn once it has, at
  // its end, so until then the column says so.
  if (loading) return <SessionChatLoading agent={agent} />;
  if (empty) {
    return (
      <EmptyState className="flex-1">
        <EmptyState.Header>
          {agent ? (
            <EmptyState.Media>
              {hasMascot ? <ClaudeCodeMascot /> : <AgentMark agent={agent} className="size-10" />}
            </EmptyState.Media>
          ) : null}
          <EmptyState.Title>{t('sessions.chat.empty.title')}</EmptyState.Title>
          <EmptyState.Description>{t('sessions.chat.empty.description')}</EmptyState.Description>
        </EmptyState.Header>
      </EmptyState>
    );
  }
  return (
    <CommandTailContext.Provider value={chat}>
      <ChatTranscript className="max-w-none">
        {hasEarlier ? (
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
        {opens ? <SessionChatStart chat={chat} /> : null}
        {shown.map((id) => (
          <SessionChatTurn
            key={id}
            chat={chat}
            id={id}
            found={found === id}
            timed={writingIsTimed(agent)}
          />
        ))}
        <SessionChatSending chat={chat} />
        <SessionChatActivity chat={chat} />
      </ChatTranscript>
    </CommandTailContext.Provider>
  );
}
