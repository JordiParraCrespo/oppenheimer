import type { HeldFile } from '../hooks/use-held-files';

/** What a composer holds that was not sent: its words and its files. */
interface Unsent {
  text: string;
  files: readonly HeldFile[];
}

/**
 * The message a chat's composer held when it left the page, for the one that
 * comes back: a session that stops takes its chat away, and its pane, which
 * makes this once, stays. A chat behind the terminal keeps its own (`ChatCover`).
 */
export interface UnsentMessage {
  keep: (message: Unsent) => void;
  read: () => Unsent;
  /** A send that ended after its composer had left: what went is not unsent. */
  sent: (text: string, files: readonly string[]) => void;
}

export function createUnsentMessage(): UnsentMessage {
  let held: Unsent = { text: '', files: [] };
  return {
    keep: (message) => {
      held = message;
    },
    read: () => held,
    sent: (text, files) => {
      held = {
        text: held.text === text ? '' : held.text,
        files: held.files.filter((file) => !files.includes(file.id)),
      };
    },
  };
}
