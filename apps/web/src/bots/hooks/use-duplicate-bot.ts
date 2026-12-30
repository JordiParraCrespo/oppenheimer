import { useDuplicateBot } from '@oppenheimer/frontend-consumer/react';
import { notifySuccess } from '@oppenheimer/frontend-web';
import { useNavigate } from '@tanstack/react-router';

/**
 * Duplicate: a copy of the bot set up as it is, right after it, then the copy's
 * Profile, where it is renamed. The sidebar row, the chat's panel and the settings start
 * one the same way; the surface shows `error` until `reset`.
 */
export function useDuplicateBotAction() {
  const navigate = useNavigate();
  const duplicate = useDuplicateBot({
    onSuccess: (copy) => {
      notifySuccess('botDuplicated', { name: copy.name });
      void navigate({ to: '/bots/$botId/settings/profile', params: { botId: copy.id } });
    },
  });
  return {
    duplicate: (id: string) => duplicate.mutate(id),
    pending: duplicate.isPending,
    error: duplicate.error,
    reset: () => duplicate.reset(),
  };
}
