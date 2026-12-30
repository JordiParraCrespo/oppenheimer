import { useFeatureFlag } from '@oppenheimer/frontend-core/react';
import { hasChatOf } from '@oppenheimer/shared/agents';
import { useState } from 'react';

/** A chat the host is about to send, and how its pane stops expecting it. */
interface ChatComing {
  coming: boolean;
  /** It did not come with the terminal, so the session may still be starting. */
  late: boolean;
  onLate: () => void;
  /** The terminal attached and no chat came with it (`useNoChat`). */
  onNoChat: () => void;
}

/**
 * Whether a live session's chat is still to come, so its pane can hold the
 * chat's place, and the view switch's, rather than draw the terminal and swap
 * it a moment later. However long the host takes to be reached or to start
 * the agent, it is coming; only an attached terminal can tell that it is not.
 * A session that stops and starts again is asked afresh.
 */
export function useChatComing(
  agent: string,
  { live, available }: { live: boolean; available: boolean },
): ChatComing {
  const flag = useFeatureFlag('session_chat_view');
  const [none, setNone] = useState(false);
  const [late, setLate] = useState(false);
  if (none && !live) setNone(false);
  if (late && !live) setLate(false);
  return {
    coming: flag && live && !available && !none && hasChatOf(agent),
    late,
    onLate: () => setLate(true),
    onNoChat: () => setNone(true),
  };
}
