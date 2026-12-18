const holders = new Set<() => boolean>();

/**
 * What a switch of account would throw away: each open editor whose text is
 * not saved anywhere says so here while it is mounted. Drafts kept in
 * `accountStorage` (composers) are not lost by a switch and do not register:
 * they come back when the tab returns to their account. A composer that holds
 * its draft in state alone (a session's chat) registers through its box
 * (`ComposerEmojiBox` in the web kit).
 */
export const unsavedInput = {
  /** Registers an editor's check; returns the way to remove it. */
  register(isDirty: () => boolean): () => void {
    holders.add(isDirty);
    return () => holders.delete(isDirty);
  },
  /** Whether a switch now would lose something the person typed. */
  any(): boolean {
    for (const isDirty of holders) if (isDirty()) return true;
    return false;
  },
};
