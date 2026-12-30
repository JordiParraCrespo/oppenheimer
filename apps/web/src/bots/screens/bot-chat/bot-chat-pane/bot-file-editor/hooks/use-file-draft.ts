import type { BotDocumentEntity } from '@oppenheimer/frontend-consumer';
import { useReloadBotDocuments, useSaveBotDocument } from '@oppenheimer/frontend-consumer/react';
import { useStoredText } from '@oppenheimer/frontend-web';
import { useState } from 'react';
import { flushSync } from 'react-dom';
import { fileDraftId, fileDrafts, readFileDraft, writeFileDraft } from '../../lib/file-drafts';

/**
 * One file's text as the person left it: what is saved, or what they typed
 * over it, kept until it is saved or discarded. A save names the revision it
 * was typed over, so the API refuses it when somebody saved the file since.
 * What is typed while a save is on its way stays, over the revision it made.
 * `opened` counts the texts that did not come from the person's own typing (a
 * discard, a restored revision, the bot's own edit), each of which the editor
 * has to open afresh.
 */
export function useFileDraft(botId: string, read: BotDocumentEntity) {
  const [stored, setStored] = useState(read);
  // What a save answered with is newer than the list until the list is told.
  const document = stored.revision > read.revision ? stored : read;
  const id = fileDraftId(botId, document.name);
  const draft = readFileDraft(useStoredText(fileDrafts, id));
  const save = useSaveBotDocument();
  const reload = useReloadBotDocuments();
  const content = draft?.content ?? document.content;
  const [held, setHeld] = useState({ content, opened: 0 });
  if (held.content !== content) setHeld({ content, opened: held.opened + 1 });

  const write = (next: string) => {
    setHeld((current) => ({ ...current, content: next }));
    writeFileDraft(
      id,
      next === document.content ? null : { base: draft?.base ?? document.revision, content: next },
    );
  };

  return {
    content,
    revision: document.revision,
    dirty: draft !== null,
    opened: held.opened,
    write,
    saving: save.isPending,
    error: save.error,
    dismissError: save.reset,
    save: () => {
      if (!draft || save.isPending) return;
      // The draft goes when its text is saved, though the editor closed meanwhile;
      // a refusal is in `error`.
      save
        .mutateAsync({
          id: botId,
          name: document.name,
          input: { content: draft.content, baseRevision: draft.base },
        })
        .then(
          (saved) => {
            const since = readFileDraft(fileDrafts.read(id));
            const typedSince = since !== null && since.content !== saved.content;
            // In one render: the draft gone while the file still reads as it
            // was would open the editor afresh, on the old text.
            flushSync(() => {
              setStored(saved);
              writeFileDraft(
                id,
                typedSince ? { base: saved.revision, content: since.content } : null,
              );
            });
          },
          () => undefined,
        );
    },
    discard: () => {
      writeFileDraft(id, null);
      save.reset();
    },
    /** After a conflict: the file as it is now, in place of what was typed. */
    reload: () => {
      writeFileDraft(id, null);
      save.reset();
      void reload(botId);
    },
  };
}
