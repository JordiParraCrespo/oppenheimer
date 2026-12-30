import { ChatTranscript } from '@oppenheimer/design-system-web';
import { LoaderIcon } from '@oppenheimer/design-system-web/icons';
import {
  type SessionChat as Chat,
  type SessionAgent,
  writingIsTimed,
} from '@oppenheimer/frontend-consumer';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ElapsedClock } from '../components/elapsed-clock';
import { type ChatStart, formatStartElapsed } from '../lib/chat-view';
import { CommandTailContext } from './hooks/use-command-tail';
import { drawnTurns } from './lib/start-turn';
import { SessionChatActivity } from './session-chat-activity';
import { SessionChatLoading } from './session-chat-loading';
import { SessionChatPlaceholder } from './session-chat-placeholder';
import { SessionChatSending } from './session-chat-sending';
import { SessionChatStart } from './session-chat-start';
import { SessionChatTurn } from './session-chat-turn/session-chat-turn';

/**
 * What the chat's column holds: a line while the history is still arriving, an
 * empty conversation, a session just started (`ChatStart`), or the turns
 * drawn, under a spinner while there are earlier ones, with what is being sent
 * and what the agent is doing after them. A Claude Code conversation opens as
 * its terminal does (`SessionChatStart`), from the start's first frame: at the
 * first turn only, so not while there are turns above.
 */
export function SessionChatConversation({
  chat,
  agent,
  loading,
  start: startInHand,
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
  // A conversation emptied later (`/clear`) is not starting again.
  const [spoken, setSpoken] = useState(false);
  if (shown.length > 0 && !spoken) setSpoken(true);
  const start = spoken && shown.length === 0 ? null : startInHand;
  // A start in hand, with nothing of the conversation written yet.
  const starting = start !== null && shown.length === 0;
  if (starting && !start.task && loading) {
    return (
      <SessionChatPlaceholder agent={agent} title={t('sessions.provisioning.title')} waiting>
        {start.line}{' '}
        <span aria-hidden>
          <ElapsedClock since={start.since} ticking format={formatStartElapsed} />
        </span>
        {start.note ? <span className="mt-2 block">{start.note}</span> : null}
      </SessionChatPlaceholder>
    );
  }
  const turns = drawnTurns(shown, { start, first });
  const drawsStart = starting && turns.length > 0;
  const hasEarlier = first > 0 || older !== 'none';
  const opens = agent === 'claude-code' && !hasEarlier;
  // The history is still arriving: the conversation is drawn once it has, at
  // its end, so until then the column says so, unless it has a start to draw.
  if (loading && !drawsStart) return <SessionChatLoading agent={agent} />;
  if (empty && !drawsStart) {
    return (
      <SessionChatPlaceholder agent={agent} title={t('sessions.chat.empty.title')}>
        {t('sessions.chat.empty.description')}
      </SessionChatPlaceholder>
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
        {turns.map(({ id, key, start: standsFor, sent }) => (
          <SessionChatTurn
            key={key}
            chat={chat}
            id={id}
            found={found === id}
            timed={writingIsTimed(agent)}
            start={standsFor}
            sent={sent}
          />
        ))}
        <SessionChatSending chat={chat} />
        <SessionChatActivity chat={chat} />
      </ChatTranscript>
    </CommandTailContext.Provider>
  );
}
