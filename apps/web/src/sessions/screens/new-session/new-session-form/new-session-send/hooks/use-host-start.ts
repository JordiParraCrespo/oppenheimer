import {
  useCreateSession,
  useProjectGoneSnapshot,
  useUploadSessionAttachment,
} from '@oppenheimer/frontend-consumer/react';
import { toCreateInput } from '../../../../../lib/session-options';
import { useNewSessionDraft } from '../../hooks/use-new-session-form';
import type { useSendAttempt } from './use-send-attempt';

/**
 * Starting the draft on its host: an upload per file, then the create that
 * names them. The draft and the projects are read once, on send.
 */
export function useHostStart({ keyFor, started }: ReturnType<typeof useSendAttempt>) {
  const { getValues } = useNewSessionDraft();
  // Needed only to send a remembered project the workspace no longer has as
  // none.
  const projectGone = useProjectGoneSnapshot();
  const upload = useUploadSessionAttachment();
  const create = useCreateSession({
    onSuccess: (session, { input }) => started(session, input),
  });

  /**
   * Each file's upload id, all uploaded at once; null when one failed. The API
   * names an upload by its owner and its bytes, so sending the same files again
   * answers the same ids — the same body, so the same key — and a second press
   * of send, or two in one frame, is the create the first one was.
   */
  async function attach(files: File[]): Promise<string[] | null> {
    try {
      return await Promise.all(files.map(async (file) => (await upload.mutateAsync(file)).id));
    } catch {
      // The failure is the mutation's error, which the composer's alert reads.
      return null;
    }
  }

  async function start(prompt: string, files: File[], name: string) {
    const draft = getValues();
    if (!toCreateInput(draft, { prompt, attachmentIds: [] })) return;
    create.reset();
    upload.reset();
    const attachmentIds = await attach(files);
    if (!attachmentIds) return;
    const projectId = draft.projectId && !projectGone(draft.projectId) ? draft.projectId : null;
    const input = toCreateInput({ ...draft, projectId }, { prompt, attachmentIds, name });
    if (!input) return;
    create.mutate({ idempotencyKey: keyFor(input), input });
  }

  return { start, requests: [upload, create], pending: upload.isPending || create.isPending };
}
