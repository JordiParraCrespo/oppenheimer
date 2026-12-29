import { useComposerDraft, useStoredText } from '@oppenheimer/frontend-web';
import type { Dispatch, SetStateAction } from 'react';
import { sessionDrafts } from '../../../lib/session-drafts';

/** Nothing is ever kept under it: what a reader with no session of their own subscribes to. */
const NO_SESSION = '';

/**
 * The composer's draft: kept for `sessionId` (`sessionDrafts`), or in the
 * composer alone for a reader who has none to keep it under (a guest on a
 * shared link). A send that ends after the composer has left still clears it.
 */
export function useSessionDraft(
  sessionId: string | undefined,
): [string, Dispatch<SetStateAction<string>>] {
  const own = useComposerDraft();
  const kept = useStoredText(sessionDrafts, sessionId ?? NO_SESSION);
  if (!sessionId) return own;
  return [
    kept,
    (next) =>
      sessionDrafts.write(
        sessionId,
        typeof next === 'function' ? next(sessionDrafts.read(sessionId)) : next,
      ),
  ];
}
