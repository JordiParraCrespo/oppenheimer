import type { HeldFile } from '../hooks/use-held-files';

/** What a composer held that was not sent: its words and its files. */
interface Unsent {
  text: string;
  files: readonly HeldFile[];
}

/**
 * The message a chat's composer had when its view went away, for the one that
 * comes back: the pane makes it once and outlives the chat, which leaves with
 * each move to the terminal. Written as the composer leaves and read as it
 * mounts, so a keystroke still re-renders the composer alone.
 */
export interface UnsentMessage {
  keep: (message: Unsent) => void;
  read: () => Unsent;
}

export function createUnsentMessage(): UnsentMessage {
  let held: Unsent = { text: '', files: [] };
  return {
    keep: (message) => {
      held = message;
    },
    read: () => held,
  };
}
