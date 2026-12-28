import { useNavigate } from '@tanstack/react-router';
import { useRef } from 'react';
import { useNewSessionTab } from '../../../../../hooks/use-new-session-tab';
import { forgetSentName, forgetSentTask } from '../../lib/new-session-task';

/** What a start says of the session it asks for, on a host or at a vendor. */
interface SentInput {
  prompt?: string;
  name?: string;
}

/**
 * One attempt at starting the draft's session, on a host or at a vendor:
 * `keyFor` its request, and `started` once a session answers it, which
 * forgets what was sent and opens the session in the New session tab's place.
 */
export function useSendAttempt() {
  const navigate = useNavigate();
  const newTab = useNewSessionTab();
  const attempt = useRef<{ key: string; body: string } | null>(null);

  /**
   * The key that makes a second press of send safe, minted for one request.
   *
   * The same request sent again reuses its key: if the first response was lost,
   * the retry returns the session that request already made rather than
   * building a second worktree and a second branch. A *different* request — the
   * host or the repository changed after a failure — gets a key of its own, or
   * the API would answer it with the session the first one made.
   */
  function keyFor(input: SentInput): string {
    const body = JSON.stringify(input);
    if (attempt.current?.body !== body) attempt.current = { key: crypto.randomUUID(), body };
    return attempt.current.key;
  }

  function started(session: { id: string }, input: SentInput) {
    attempt.current = null;
    forgetSentTask(input.prompt);
    forgetSentName(input.name);
    newTab.close();
    navigate({ to: '/sessions/$sessionId', params: { sessionId: session.id } });
  }

  return { keyFor, started };
}
