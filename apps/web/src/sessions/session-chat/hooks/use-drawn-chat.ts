import type { SessionChat } from '@oppenheimer/frontend-consumer';
import { createContext, use } from 'react';

/**
 * The chat a turn is part of, for what is deep in the turn and subscribes to
 * it on its own: a running command's row, an image asked of the host.
 */
export const DrawnChatContext = createContext<SessionChat | null>(null);

export function useDrawnChat(): SessionChat | null {
  return use(DrawnChatContext);
}
