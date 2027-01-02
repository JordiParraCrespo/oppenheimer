import { useRef, useState } from 'react';
import { NEW_SKILL, type OpenFile, skillFile } from '../../../../lib/document-files';

/** What stands beside the chat in the activity panel's place. */
export type ChatSideView =
  | { kind: 'feed' }
  | { kind: 'session'; sessionId: string }
  | {
      kind: 'file';
      file: OpenFile;
      full: boolean;
      /** The editor's own identity: a new skill keeps its editor, and the cursor in it, once it is saved. */
      editor: OpenFile;
    };

/**
 * What opens beside the chat in the activity panel's place, the activity feed,
 * one session or one of the bot's files, and what opened it, which takes the
 * focus back on `close`.
 * A session opened from the feed goes back to the row that opened the feed,
 * since the feed's own rows are gone by then; one opened from the chat, to its
 * line there. `dismiss` drops the view without that, as when the panel goes
 * with it.
 */
export function useChatSide() {
  const [view, setView] = useState<ChatSideView | null>(null);
  /** What was pressed since the panel last stood in its own place, latest last. */
  const openers = useRef<HTMLElement[]>([]);

  const open = (next: ChatSideView) => {
    if (!view) openers.current = [];
    const opener = document.activeElement;
    // The row after it takes the focus when what opened from it was deleted or put away.
    for (const back of [opener?.nextElementSibling, opener])
      if (back instanceof HTMLElement) openers.current.push(back);
    setView(next);
  };

  return {
    view,
    openFeed: () => open({ kind: 'feed' }),
    openSession: (sessionId: string) => open({ kind: 'session', sessionId }),
    openFile: (file: OpenFile) => open({ kind: 'file', file, full: false, editor: file }),
    /** Another file in the editor that is open; what opened the editor stays its way back. */
    switchFile: (file: OpenFile) =>
      setView((now) => (now?.kind === 'file' ? { ...now, file, editor: file } : now)),
    /** The new skill in the open editor was saved: it is that skill's file now. */
    skillAdded: (skillId: string) =>
      setView((now) =>
        now?.kind === 'file' && now.file === NEW_SKILL ? { ...now, file: skillFile(skillId) } : now,
      ),
    setFull: (full: boolean) => setView((now) => (now?.kind === 'file' ? { ...now, full } : now)),
    close: () => {
      setView(null);
      requestAnimationFrame(() =>
        openers.current
          .filter((opener) => opener.isConnected)
          .at(-1)
          ?.focus(),
      );
    },
    dismiss: () => setView(null),
  };
}
