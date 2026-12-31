import type { BotDocumentEntity } from '@oppenheimer/frontend-consumer';
import { useBotDocumentSave, useReloadBotDocuments } from '@oppenheimer/frontend-consumer/react';
import { useStoredText } from '@oppenheimer/frontend-web';
import { useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import {
  type FileDraft,
  fileDraftId,
  fileDrafts,
  keptFileDraft,
  readFileDraft,
  sameText,
  unsavedDraft,
} from '../../lib/file-drafts';

/**
 * One file's text as the person left it: what is saved, or what they typed
 * over it, kept until it is saved, taken back, or given up for the file as it
 * is now. A save names the revision it was typed over, so the API refuses it
 * when somebody saved the file since. What is typed while a save is on its way
 * stays, over the revision it made. `opened` counts the texts that did not
 * come from the person's own typing (a restored revision, the bot's own edit),
 * each of which the editor has to open afresh.
 */
export function useFileDraft(botId: string, read: BotDocumentEntity) {
  const [stored, setStored] = useState(read);
  // What a save answered with is newer than the list until the list is told.
  const document = stored.revision > read.revision ? stored : read;
  const id = fileDraftId(botId, document.name);
  const draft = unsavedDraft(useStoredText(fileDrafts, id), document.content);
  const { save, saving } = useBotDocumentSave(botId, document.name);
  // From the press, before `saving` has been drawn: a second one sends nothing.
  const sending = useRef(false);
  /**
   * The drafts given up, which undo brings back, each over the revision it was
   * typed on, or the one a save from here made of that. Empty again when a text
   * that was not typed here opens the editor afresh.
   */
  const [givenUp, setGivenUp] = useState<readonly FileDraft[]>([]);
  const reload = useReloadBotDocuments();
  const content = draft?.content ?? document.content;
  const [held, setHeld] = useState({ content, opened: 0 });
  if (!sameText(held.content, content)) {
    setHeld({ content, opened: held.opened + 1 });
    // The editor opens afresh, with nothing left to undo.
    setGivenUp([]);
  }

  const write = (next: string) => {
    setHeld((current) => ({ ...current, content: next }));
    // While a save is on its way the old text is a change like any other.
    const untouched = sameText(next, document.content) && !saving && !sending.current;
    const undone = givenUp.find((given) => sameText(given.content, next));
    if (untouched) {
      if (draft && !givenUp.some((given) => sameText(given.content, draft.content)))
        setGivenUp([...givenUp, draft]);
      fileDrafts.write(id, '');
      return;
    }
    const base = undone?.base ?? draft?.base ?? document.revision;
    fileDrafts.write(id, keptFileDraft({ base, content: next }));
  };

  return {
    content,
    revision: document.revision,
    saved: document.content,
    dirty: draft !== null,
    opened: held.opened,
    write,
    saving,
    error: save.error,
    dismissError: save.reset,
    save: () => {
      if (!draft || saving || sending.current) return;
      sending.current = true;
      const settle = fileDrafts.setter(id);
      const forget = (text: string) => (kept: string) =>
        readFileDraft(kept)?.content === text ? '' : kept;
      // Settled though the editor closed meanwhile; a refusal is in `error`.
      save
        .mutateAsync({
          id: botId,
          name: document.name,
          input: { content: draft.content, baseRevision: draft.base },
        })
        .then(
          (saved) => {
            sending.current = false;
            // In one render: the draft gone while the file still reads as it
            // was would open the editor afresh, on the old text.
            flushSync(() => {
              setStored(saved);
              // The person has seen the revision this made; an older one they have not.
              setGivenUp((given) =>
                given.map((each) =>
                  each.base === draft.base ? { ...each, base: saved.revision } : each,
                ),
              );
              settle((kept) => {
                const since = readFileDraft(forget(saved.content)(kept));
                return since ? keptFileDraft({ ...since, base: saved.revision }) : '';
              });
            });
          },
          () => {
            sending.current = false;
            settle(forget(document.content));
          },
        );
    },
    /** After a conflict: the file as it is now, in place of what was typed, once it is here. */
    reload: async () => {
      const settle = fileDrafts.setter(id);
      const given = fileDrafts.read(id);
      try {
        await reload(botId, { throwOnError: true });
      } catch {
        // The list says that it could not be read; what was typed stays.
        return;
      }
      // What was typed since the press was not given up: it stays, and so does the refusal.
      let typedSince = false;
      settle((kept) => {
        typedSince = kept !== given;
        return typedSince ? kept : '';
      });
      if (!typedSince) save.reset();
    },
  };
}
