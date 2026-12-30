import type { HeldFile } from '../hooks/use-held-files';

/**
 * The files a chat's composer held when it left the page, for the one that
 * comes back: a session that stops takes its chat away, and its pane, which
 * makes this once, stays. They go with the pane; the words beside them are
 * kept on the device (`sessionDrafts`). A chat behind the terminal keeps its
 * own (`ChatCover`).
 */
export interface UnsentFiles {
  keep: (files: readonly HeldFile[]) => void;
  read: () => readonly HeldFile[];
  /** A send that ended after its composer had left: what went is not unsent. */
  sent: (files: readonly string[]) => void;
}

export function createUnsentFiles(): UnsentFiles {
  let held: readonly HeldFile[] = [];
  return {
    keep: (files) => {
      held = files;
    },
    read: () => held,
    sent: (files) => {
      held = held.filter((file) => !files.includes(file.id));
    },
  };
}
