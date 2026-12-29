import { createContext, type RefObject, useContext } from 'react';

/**
 * The chat's scrolling pane, for what inside it reads or moves the scroll.
 * The ref never changes, so nothing re-renders through it.
 */
export const ChatPaneContext = createContext<RefObject<HTMLDivElement | null> | null>(null);

export function useChatPane() {
  return useContext(ChatPaneContext);
}
