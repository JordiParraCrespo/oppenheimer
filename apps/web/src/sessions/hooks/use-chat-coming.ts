import { useTimeout } from '@oppenheimer/frontend-core/react';
import { hasChatOf } from '@oppenheimer/shared/agents';
import { useState } from 'react';

/**
 * How long a host may take to send a session's chat before its pane takes it
 * for one that never will (a runner from before that agent's chat). One that
 * does sends its first word as the terminal attaches.
 */
const CHAT_COMES_MS = 5_000;

/**
 * Whether a live session's chat is still to come, so its pane can hold the
 * chat's place, and the view switch's, rather than draw the terminal and swap
 * it a moment later.
 */
export function useChatComing(
  agent: string,
  { live, available }: { live: boolean; available: boolean },
): boolean {
  const [gaveUp, setGaveUp] = useState(false);
  const coming = live && !available && !gaveUp && hasChatOf(agent);
  useTimeout(coming || null, CHAT_COMES_MS, () => setGaveUp(true));
  return coming;
}
