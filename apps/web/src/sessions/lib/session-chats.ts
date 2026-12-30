import { SessionChat } from '@oppenheimer/frontend-consumer';

/**
 * Each session's chat this tab has read, kept so coming back to a session
 * draws its conversation at once instead of waiting on the host's history.
 *
 * The pane is keyed by the session, so moving between sessions mounts it
 * afresh, and the host sends the conversation's last turns again on every
 * attach (all of it, from a runner that cannot send the tail). A chat kept
 * here already holds them: the history that comes again is checked
 * against what is held and publishes nothing where it matches
 * (`SessionChat.apply`), so the conversation stays drawn while it arrives.
 *
 * Memory only, and bounded like the terminal's pictures
 * (`terminal-snapshots.ts`): the most recent `LIMIT` are kept, about the
 * sessions one works through in a day, and a reload starts empty.
 */
const LIMIT = 20;

const chats = new Map<string, SessionChat>();

/** The chat kept under `key`, or a new one kept from now on. */
export function sessionChatFor(key: string): SessionChat {
  const chat = chats.get(key) ?? new SessionChat();
  // Re-inserted so the Map's order is least to most recently read.
  chats.delete(key);
  chats.set(key, chat);
  while (chats.size > LIMIT) {
    const oldest = chats.keys().next().value;
    if (oldest === undefined) break;
    chats.delete(oldest);
  }
  return chat;
}
