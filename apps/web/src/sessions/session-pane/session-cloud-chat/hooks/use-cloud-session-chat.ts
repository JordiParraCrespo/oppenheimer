import type { PendingCloudReply, SessionChat } from '@oppenheimer/frontend-consumer';
import { useCloudChatFeed } from '@oppenheimer/frontend-consumer/react';
import { tabAccountId } from '@oppenheimer/frontend-core';
import { useSubscription } from '@oppenheimer/frontend-core/react';
import { useState } from 'react';
import { useSessionChat } from '../../../hooks/use-session-chat';
import { identityKey } from '../../../lib/identity-key';
import { sessionDrafts } from '../../../lib/session-drafts';

/** Replies listed by id and state, so a read that changes none of them changes nothing on screen. */
const keyOf = (replies: readonly PendingCloudReply[]) =>
  replies.map((reply) => `${reply.id}:${reply.state}`).join();

/**
 * A Claude Code cloud session's chat, kept current from what its hook sent:
 * the same chat a host session's terminal feeds, the replies it does not show
 * yet (waiting for the agent's turn to end, or sent from a host to wake it),
 * and a reply that did not reach the API, whose words go back to the composer
 * unless something else is being written there.
 */
export function useCloudSessionChat(sessionId: string): {
  chat: SessionChat;
  pending: readonly PendingCloudReply[];
  failure: unknown;
  dismissFailure: () => void;
} {
  // Its own key: the session's pane keeps one under the session's id for a
  // terminal to feed, and a cloud session has none, so that one stays empty
  // and the bar offers no Terminal/Chat switch.
  const chat = useSessionChat(`cloud:${sessionId}`);
  const open = useCloudChatFeed(sessionId);
  const [pending, setPending] = useState<readonly PendingCloudReply[]>([]);
  const [failure, setFailure] = useState<unknown>(null);
  // Reads the session's chat from the API on a timer, and lends the
  // chat's composer the way to send a reply, until the pane goes.
  useSubscription(identityKey(open, chat), () => {
    let stop: (() => void) | null = null;
    let gone = false;
    const account = tabAccountId();
    void open(chat, {
      onPending: (next) => setPending((now) => (keyOf(now) === keyOf(next) ? now : next)),
      onReplyFailed: (error, text) => {
        setFailure(error);
        // It can fail after a switch of account: the words are not the next one's.
        if (tabAccountId() !== account || sessionDrafts.read(sessionId)) return;
        sessionDrafts.write(sessionId, text);
      },
    }).then((feed) => {
      if (!gone) stop = feed.start();
    });
    return () => {
      gone = true;
      stop?.();
    };
  });
  return { chat, pending, failure, dismissFailure: () => setFailure(null) };
}
