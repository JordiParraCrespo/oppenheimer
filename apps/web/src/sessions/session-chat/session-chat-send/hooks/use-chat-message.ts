import { useOnUnmount, useUnsavedInput } from '@oppenheimer/frontend-core/react';
import { useState } from 'react';
import { type HeldFile, useHeldFiles } from '../../../hooks/use-held-files';
import { useTakeFiles } from '../../../hooks/use-take-files';
import type { FileHandOff } from '../../../lib/file-hand-off';
import { sessionDrafts } from '../../../lib/session-drafts';
import { CHAT_MESSAGE_MAX_FILES } from '../../../lib/session-files';
import type { UnsentFiles } from '../../../lib/unsent-files';
import { useSessionDraft } from './use-session-draft';

/** How a send went: all of it, or the files that reached the host before one did not. */
export type ChatSendResult = { sent: true } | { sent: false; landed: readonly string[] };

/**
 * The composer's next message, from its words and files to its send. When the pane
 * hands files in (`handOff`), the paperclip, a paste on the chat and a drop on
 * the pane all go through `useHeldFiles`, New session's rule, and wait
 * over the field until the message goes. While they upload, `sending` holds
 * the send; what did not reach the host stays, with the words, to be sent
 * again. The words are kept for `sessionId` while the person is away
 * (`useSessionDraft`).
 */
export function useChatMessage({
  sessionId,
  handOff,
  unsent,
  onSend,
}: {
  sessionId: string | undefined;
  handOff: FileHandOff | undefined;
  /** Where the files wait while the session is stopped; it opens with what is there. */
  unsent: UnsentFiles | undefined;
  onSend: (text: string, files: HeldFile[]) => Promise<ChatSendResult>;
}) {
  const [draft, setDraft] = useSessionDraft(sessionId);
  const [sending, setSending] = useState(false);
  const { files, refusal, hold, release } = useHeldFiles(CHAT_MESSAGE_MAX_FILES, unsent?.read());
  useOnUnmount(() => unsent?.keep(files));
  useTakeFiles(handOff, hold);
  // The words come back after a switch of account; the files would not, so it asks first.
  useUnsavedInput(files.length > 0);

  async function submit(text: string) {
    const carried = files;
    // A guest sends words alone, which go at once: nothing is written meanwhile.
    const forgetSent = sessionId ? sessionDrafts.sending(sessionId, text) : () => setDraft('');
    // Only files take long enough to say so; words alone go at once.
    if (carried.length > 0) setSending(true);
    const result = await onSend(text, carried);
    setSending(false);
    if (result.sent) {
      unsent?.sent(carried.map((file) => file.id));
      // What was written while the files uploaded was not sent: it stays.
      forgetSent();
      // By id, so a file dropped while these uploaded stays for the next message.
      release(carried.map((file) => file.id));
    } else if (result.landed.length > 0) {
      unsent?.sent(result.landed);
      release(result.landed);
    }
  }

  return { draft, setDraft, files, refusal, hold, release, sending, submit };
}
