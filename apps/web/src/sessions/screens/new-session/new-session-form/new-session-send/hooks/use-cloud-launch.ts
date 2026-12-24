import type { StartCloudSessionInput } from '@oppenheimer/frontend-consumer';
import { useProjectGoneSnapshot, useStartCloudSession } from '@oppenheimer/frontend-consumer/react';
import { useRef, useState } from 'react';
import { toStartCloudInput } from '../../../../../lib/session-options';
import { useNewSessionDraft } from '../../hooks/use-new-session-form';
import { newSessionName } from '../../lib/new-session-task';
import type { useSendAttempt } from './use-send-attempt';

/**
 * Launching the draft at the vendor picked. It goes to the session, as any
 * start does, and opens no tab: a tab opened in the press sat blank while the
 * vendor answered and closed empty on a refusal (#836). The session's page and
 * its row link to the vendor.
 */
export function useCloudLaunch({ keyFor, started }: ReturnType<typeof useSendAttempt>) {
  const { getValues } = useNewSessionDraft();
  const projectGone = useProjectGoneSnapshot();
  const request = useStartCloudSession({
    onSuccess: (session, { input }) => started(session, input),
  });
  const last = useRef<StartCloudSessionInput | null>(null);
  // Files ride a host session's first task; a vendor's agent takes none, and
  // a file is never dropped without a word.
  const [filesRefused, setFilesRefused] = useState(false);

  function launch(input: StartCloudSessionInput) {
    last.current = input;
    request.reset();
    request.mutate({ idempotencyKey: keyFor(input), input });
  }

  function start(prompt: string, files: File[]) {
    const draft = getValues();
    const projectId = draft.projectId && !projectGone(draft.projectId) ? draft.projectId : null;
    const input = toStartCloudInput({ ...draft, projectId }, prompt, newSessionName());
    setFilesRefused(files.length > 0);
    if (!input || files.length > 0) return;
    launch(input);
  }

  return {
    start,
    /**
     * Sends the last launch again: that very request — its task, its
     * repository and its key — whatever the chips hold by now.
     */
    retry: () => last.current && launch(last.current),
    request,
    filesRefused,
    dismissFilesRefused: () => setFilesRefused(false),
  };
}
