import type { HeldFile } from '../hooks/use-held-files';
import { createKept, type Kept } from './kept';

/** What a composer held that was not sent: its words and its files. */
export interface Unsent {
  text: string;
  files: readonly HeldFile[];
}

/**
 * The message a chat's composer had when its view went away, for the one that
 * comes back.
 */
export interface UnsentMessage extends Kept<Unsent> {
  /**
   * A message a composer took with it that was not sent after all: to the
   * composer on screen now, or kept for the next one. What was written since
   * stays, after it.
   */
  giveBack: (message: Unsent) => void;
  /** Take what is given back while mounted; returns the function that stops. */
  register: (receive: (message: Unsent) => void) => () => void;
}

/** `message` ahead of what was written after it. */
export function aheadOf(message: Unsent, since: Unsent): Unsent {
  return {
    text: [message.text, since.text].filter((text) => text !== '').join('\n'),
    files: [...message.files, ...since.files],
  };
}

export function createUnsentMessage(): UnsentMessage {
  const kept = createKept<Unsent>({ text: '', files: [] });
  let current: ((message: Unsent) => void) | null = null;
  return {
    ...kept,
    giveBack: (message) => {
      if (current) current(message);
      else kept.keep(aheadOf(message, kept.read()));
    },
    register: (receive) => {
      current = receive;
      return () => {
        if (current === receive) current = null;
      };
    },
  };
}
