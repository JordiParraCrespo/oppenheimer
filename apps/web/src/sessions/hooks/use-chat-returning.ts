import { useTimeout } from '@oppenheimer/frontend-core/react';
import { useState } from 'react';

/** Longer than any entrance in the chat: the messages rise into place for 220ms. */
const ENTRANCES_MS = 500;

/**
 * Whether the chat is coming back from behind the terminal, or was only ever
 * behind it: its cover then holds its entrances still (`ChatCover`). Off
 * again once they would have ended, so a message that lands later rises.
 */
export function useChatReturning(shown: boolean): boolean {
  const [returning, setReturning] = useState(!shown);
  if (!shown && !returning) setReturning(true);
  useTimeout(shown && returning ? 'returning' : null, ENTRANCES_MS, () => setReturning(false));
  return returning;
}
