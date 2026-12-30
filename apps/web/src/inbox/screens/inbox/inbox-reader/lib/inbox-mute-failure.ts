/**
 * The last mute or unmute from an idle card that did not land. The card that
 * asked has left the list by the time the write settles (the mute takes it
 * off at the click, and Undo is pressed on a toast), so the failure is kept
 * here, outside React, and drawn by the Inbox's pane, which stays mounted.
 */
export interface InboxMuteFailure {
  error: Error;
  name: string;
  muted: boolean;
}

let failure: InboxMuteFailure | null = null;
const listeners = new Set<() => void>();

function write(next: InboxMuteFailure | null) {
  if (failure === next) return;
  failure = next;
  for (const listener of listeners) listener();
}

export const inboxMuteFailure = {
  get: (): InboxMuteFailure | null => failure,
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  set: (next: InboxMuteFailure) => write(next),
  clear: () => write(null),
};
