import { type SessionEntity, startedRecently } from '@oppenheimer/frontend-consumer';
import { useSessionOpening } from '@oppenheimer/frontend-consumer/react';
import { useFeatureFlag } from '@oppenheimer/frontend-core/react';
import { hasChatOf } from '@oppenheimer/shared/agents';
import { useState } from 'react';

/**
 * From a session's create to its chat, as one state its pane draws.
 *
 * - `opening`: the agent is not running yet (`useSessionOpening`). One opened
 *   mid-start, on a reload or another device, is told by its log, which is read
 *   at once while its row reads `starting` or for a session made a moment ago,
 *   and for any other only when its chat is `late`, so an old session costs no read.
 * - `coming`: the chat is on its way, from the start on, so the pane holds the
 *   chat's place, and the view switch's, rather than draw something else and
 *   swap it. However long the host takes to be reached or to start the agent,
 *   it is coming; only an attached terminal can tell that it is not (`onNoChat`).
 *   A session that stops and starts again is asked afresh, and holds the
 *   place from the moment it is asked back (`restarting`). One its host starts
 *   in the vendor's cloud has no chat of a terminal's to wait for: its pane is
 *   the steps, then the cloud's own.
 * - `isNew`: this pane saw the start, or it was a moment ago, so what the
 *   session was started on is what the chat opens with. A session opened later,
 *   or asked back after a stop, is read as its conversation.
 */
export function useSessionStart(
  session: SessionEntity,
  { available, restarting }: { available: boolean; restarting: boolean },
) {
  const flag = useFeatureFlag('session_chat_view');
  const [none, setNone] = useState(false);
  const [late, setLate] = useState(false);
  const [isNew, setIsNew] = useState(() => startedRecently(session, Date.now()));
  const { opening, progress, read } = useSessionOpening(session, {
    ask: !available && (isNew || late),
  });
  if (opening && !isNew) setIsNew(true);
  // One asked back is read as its conversation, however lately it was created.
  if (restarting && !opening && isNew) setIsNew(false);
  if (none && !session.isLive) setNone(false);
  if (late && !session.isLive) setLate(false);
  return {
    opening,
    progress,
    read,
    isNew,
    coming:
      flag &&
      (session.isLive || opening || restarting) &&
      !session.isCloud &&
      !available &&
      !none &&
      hasChatOf(session.agent),
    onChatLate: () => setLate(true),
    onNoChat: () => setNone(true),
  };
}
