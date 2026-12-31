import { useSession } from '@oppenheimer/frontend-consumer/react';

/**
 * The session a call was pointed at, by its name; its id while the session is
 * not read, or for one that cannot be.
 */
export function SessionTarget({ sessionId }: { sessionId: string }) {
  const { data: session } = useSession(sessionId);
  return session?.name ?? sessionId;
}
