import { useOrganizations, useWorkspaceEvents } from '@oppenheimer/frontend-consumer/react';
import { useSessionRestore } from '@oppenheimer/frontend-core/react';
import { useDeviceAccounts } from '@oppenheimer/frontend-mobile';
import { Redirect } from 'expo-router';
import { Fragment, type ReactNode } from 'react';

/**
 * An account with no workspace has nowhere to work, and every screen past
 * here would refuse it; it goes to the step that makes one, as the console
 * does. Only a settled, successful empty answer decides: an unanswered query
 * says nothing, and guessing would bounce a reader out on a network blip.
 *
 * Past the gate the app is in the active account's workspace, so this is
 * where its change feed is held open, once, for every tab: without it a list
 * learns of a session that started waiting on you only when it next happens
 * to read. The workspace is the one the account's session acts in, never
 * whichever the list happens to put first; a session from before it named
 * one falls back to the account's only workspace.
 *
 * Everything below is keyed by the account the session was last read as, and
 * drawn only once that read has settled: a switch unmounts the previous
 * account's screens, their live streams and terminal sockets included, while
 * the session is read again, and the next account's mount on a cache that
 * read has already reconciled, so no reader is left on a dropped query.
 */
export function WorkspaceGate({ children }: { children: ReactNode }) {
  const { data, isSuccess } = useOrganizations();
  const { current } = useDeviceAccounts();
  const { data: userId } = useSessionRestore();
  const workspaceId =
    data?.find((workspace) => workspace.id === current?.workspaceId)?.id ??
    (data?.length === 1 ? data[0]?.id : undefined);
  // Closed while the session is read again, so it never redials as the next account.
  useWorkspaceEvents(userId ? workspaceId : undefined);
  if (isSuccess && data.length === 0) return <Redirect href="/onboarding/workspace" />;
  if (!userId) return null;
  return <Fragment key={userId}>{children}</Fragment>;
}
