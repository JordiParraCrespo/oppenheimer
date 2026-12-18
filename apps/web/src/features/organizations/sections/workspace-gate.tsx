import { tabWorkspace } from '@oppenheimer/frontend-consumer';
import {
  useAdoptDeviceMutes,
  useOrganizations,
  useWorkspaceEvents,
} from '@oppenheimer/frontend-consumer/react';
import { useActiveAccount } from '@oppenheimer/frontend-core/react';
import { Navigate } from '@tanstack/react-router';
import type { ReactNode } from 'react';

/**
 * Sign-up's workspace hook is best-effort, so an account can belong to no
 * workspace, and every screen in here would refuse it; send it to onboarding
 * instead. The redirect waits for a *settled, successful, empty* list: while
 * in flight (including the refetch after creating the workspace, when the
 * cache still holds `[]`) or failed, the children render, or a network blip
 * would bounce every reader out of the app or back to onboarding.
 *
 * Past the gate the console is in the tab's account's workspace, so this is
 * also where that workspace's change feed is held open, once, for every screen
 * inside, and where the mutes this browser kept before the API held them are
 * handed over.
 */
export function WorkspaceGate({ children }: { children: ReactNode }) {
  const organizations = useOrganizations();
  const { accountId, accounts } = useActiveAccount();
  const settledEmpty =
    organizations.isSuccess && !organizations.isFetching && organizations.data.length === 0;
  const workspace = tabWorkspace(
    organizations.data,
    accounts.find((account) => account.userId === accountId),
  );
  // None until there is a workspace to follow, so the onboarding redirect holds no stream.
  useWorkspaceEvents(workspace?.id);
  useAdoptDeviceMutes(workspace?.id);

  if (settledEmpty) return <Navigate to="/onboarding" replace />;
  return children;
}
