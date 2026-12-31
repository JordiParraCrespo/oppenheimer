import { useStoredText } from '@oppenheimer/frontend-web';
import { useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import {
  type FileDraft,
  fileDrafts,
  keptFileDraft,
  readFileDraft,
  sameText,
  unsavedDraft,
} from '../../lib/file-drafts';

/** An open file's text, and what can be done with it. */
export interface OpenFileDraft {
  content: string;
  /** The revision that is saved, and its text. */
  revision: number;
  saved: string;
  dirty: boolean;
  /** Changes when the editor has to open afresh. */
  opened: number;
  write: (next: string) => void;
  saving: boolean;
  error: Error | null;
  dismissError: () => void;
  save: () => void;
  /** After a conflict: the file as it is now, in place of what was typed, once it is here. */
  reload: () => Promise<void>;
}

/** What a save made: the file, and where it lives now when it was a new one. */
export interface SentFile {
  file: SavedFile;
  /** The id its draft is kept under from here on, and what opens it there. */
  moved?: { id: string; open: () => void };
}

/** A file as it is saved. */
export interface SavedFile {
  content: string;
  revision: number;
}

/**
 * One file's text as the person left it: what is saved, or what they typed
 * over it, kept until it is saved, taken back, or given up for the file as it
 * is now. A save names the revision it was typed over, so the API refuses it
 * when somebody saved the file since. What is typed while a save is on its way
 * stays, over the revision it made. `opened` counts the texts that did not
 * come from the person's own typing (a restored revision, the bot's own edit),
 * each of which the editor has to open afresh.
 */
export function useFileDraft({
  id,
  read,
  same = sameText,
  saving,
  error,
  dismissError,
  send,
  readAgain,
}: {
  /** Where this device keeps what was typed (`fileDraftId`). */
  id: string;
  read: SavedFile;
  /** Whether two texts say the same, so that one is no change over the other. */
  same?: (one: string, other: string) => boolean;
  /** A save is on its way, one begun by an editor that has closed since too. */
  saving: boolean;
  error: Error | null;
  dismissError: () => void;
  /** Saves the text over the revision it was typed on, and answers the file it made. */
  send: (draft: FileDraft) => Promise<SentFile>;
  /** Reads the file as it is now; it throws when that failed. */
  readAgain: () => Promise<unknown>;
}): OpenFileDraft {
  const [stored, setStored] = useState(read);
  // What a save answered with is newer than the list until the list is told.
  const file = stored.revision > read.revision ? stored : read;
  const draft = unsavedDraft(useStoredText(fileDrafts, id), file.content, same);
  // From the press, before `saving` has been drawn: a second one sends nothing.
  const sending = useRef(false);
  /**
   * The drafts given up, which undo brings back, each over the revision it was
   * typed on, or the one a save from here made of that. Empty again when a text
   * that was not typed here opens the editor afresh.
   */
  const [givenUp, setGivenUp] = useState<readonly FileDraft[]>([]);
  const content = draft?.content ?? file.content;
  const [held, setHeld] = useState({ content, opened: 0 });
  if (!same(held.content, content)) {
    setHeld({ content, opened: held.opened + 1 });
    // The editor opens afresh, with nothing left to undo.
    setGivenUp([]);
  }

  const write = (next: string) => {
    setHeld((current) => ({ ...current, content: next }));
    // While a save is on its way the old text is a change like any other.
    const untouched = same(next, file.content) && !saving && !sending.current;
    const undone = givenUp.find((given) => same(given.content, next));
    if (untouched) {
      if (draft && !givenUp.some((given) => same(given.content, draft.content)))
        setGivenUp([...givenUp, draft]);
      fileDrafts.write(id, '');
      return;
    }
    const base = undone?.base ?? draft?.base ?? file.revision;
    fileDrafts.write(id, keptFileDraft({ base, content: next }));
  };

  return {
    content,
    revision: file.revision,
    saved: file.content,
    dirty: draft !== null,
    opened: held.opened,
    write,
    saving,
    error,
    dismissError,
    save: () => {
      if (!draft || saving || sending.current) return;
      sending.current = true;
      const setterOf = fileDrafts.setters();
      const settle = setterOf(id);
      // Settled though the editor closed meanwhile; a refusal is in `error`.
      send(draft).then(
        ({ file: saved, moved }) => {
          sending.current = false;
          // In one render: the draft gone while the file still reads as it
          // was would open the editor afresh, on the old text.
          flushSync(() => {
            setStored(saved);
            // Somebody may have saved it again before the answer: the person has seen their own.
            const seen = Math.min(saved.revision, draft.base + 1);
            // An older revision than the one this was typed on they have not seen.
            setGivenUp((given) =>
              given.map((each) => (each.base === draft.base ? { ...each, base: seen } : each)),
            );
            const rebased = (kept: string) => {
              const since = readFileDraft(kept);
              return since && !same(since.content, draft.content)
                ? keptFileDraft({ ...since, base: seen })
                : '';
            };
            if (!moved) return settle(rebased);
            settle((kept) => {
              setterOf(moved.id)(rebased(kept));
              return '';
            });
            moved.open();
          });
        },
        () => {
          sending.current = false;
          settle((kept) => (unsavedDraft(kept, file.content, same) ? kept : ''));
        },
      );
    },
    reload: async () => {
      const settle = fileDrafts.setter(id);
      const given = fileDrafts.read(id);
      try {
        await readAgain();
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
      if (!typedSince) dismissError();
    },
  };
}
