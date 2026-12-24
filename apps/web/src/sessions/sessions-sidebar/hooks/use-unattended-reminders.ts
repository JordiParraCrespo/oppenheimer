import { useUnattendedSessionsShown } from '@oppenheimer/frontend-consumer/react';
import { useDeploymentCapabilities } from '@oppenheimer/frontend-core/react';

/**
 * Whether the Inbox reminds the reader of sessions left unread, kept on this
 * device, and after how many minutes: the deployment's number, null until it
 * has said.
 */
export function useUnattendedReminders() {
  const [on, onChange] = useUnattendedSessionsShown();
  const { data: afterMinutes = null } = useDeploymentCapabilities({
    select: (deployment) => deployment.session_unattended_after_minutes,
  });
  return { on, onChange, afterMinutes };
}
