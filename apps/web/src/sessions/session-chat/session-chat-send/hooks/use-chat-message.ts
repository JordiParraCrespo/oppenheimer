import { useOnUnmount } from '@oppenheimer/frontend-core/react';
import { useComposerDraft } from '@oppenheimer/frontend-web';
import { useRef, useState } from 'react';
import { type HeldFile, useHeldFiles } from '../../../hooks/use-held-files';
import { useTakeFiles } from '../../../hooks/use-take-files';
import type { FileHandOff } from '../../../lib/file-hand-off';
import { CHAT_MESSAGE_MAX_FILES } from '../../../lib/session-files';
import type { UnsentMessage } from '../../../lib/unsent-message';

/** How a send went: all of it, or the files that reached the host before one did not. */
export type ChatSendResult = { sent: true } | { sent: false; landed: readonly string[] };

/**
 * The composer's next message, from its words and files to its send. When the pane
 * hands files in (`handOff`), the paperclip, a paste on the chat and a drop on
 * the pane all go through `useHeldFiles`, New session's rule, and wait
 * over the field until the message goes. While they upload, `sending` holds
 * the send; what did not reach the host stays, with the words, to be sent
 * again. With `unsent`, a message not sent when the chat gives way to the
 * terminal is there when it comes back; one still on its way is not, since it
 * would be sent twice, unless its files then fail to arrive.
 */
export function useChatMessage({
  handOff,
  unsent,
  onSend,
}: {
  handOff: FileHandOff | undefined;
  unsent: UnsentMessage | undefined;
  onSend: (text: string, files: HeldFile[]) => Promise<ChatSendResult>;
}) {
  const [draft, setDraft] = useComposerDraft(unsent?.read().text);
  const [sending, setSending] = useState(false);
  const { files, refusal, hold, release } = useHeldFiles(
    CHAT_MESSAGE_MAX_FILES,
    unsent?.read().files,
  );
  useTakeFiles(handOff, hold);
  const left = useRef(false);
  useOnUnmount(() => {
    left.current = true;
    unsent?.keep(sending ? { text: '', files: [] } : { text: draft, files });
  });

  async function submit(text: string) {
    const carried = files;
    // Only files take long enough to say so; words alone go at once.
    if (carried.length > 0) setSending(true);
    const result = await onSend(text, carried);
    setSending(false);
    if (result.sent) {
      // What was written while the files uploaded was not sent: it stays.
      setDraft((current) => (current === text ? '' : current));
      // By id, so a file dropped while these uploaded stays for the next message.
      release(carried.map((file) => file.id));
    } else if (result.landed.length > 0) {
      release(result.landed);
    }
    if (!result.sent && left.current) {
      const { landed } = result;
      unsent?.keep({ text, files: carried.filter((file) => !landed.includes(file.id)) });
    }
  }

  return { draft, setDraft, files, refusal, hold, release, sending, submit };
}
