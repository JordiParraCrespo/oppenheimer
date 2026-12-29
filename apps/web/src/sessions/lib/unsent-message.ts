import type { HeldFile } from '../hooks/use-held-files';
import { createKept, type Kept } from './kept';

/** What a composer held that was not sent: its words and its files. */
interface Unsent {
  text: string;
  files: readonly HeldFile[];
}

/** The message a chat's composer had when its view went away, for the one that comes back. */
export type UnsentMessage = Kept<Unsent>;

export function createUnsentMessage(): UnsentMessage {
  return createKept<Unsent>({ text: '', files: [] });
}
