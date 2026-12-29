import { createContext, type RefObject, useContext } from 'react';

/**
 * The chat's scrolling pane, for what inside it reads or moves the scroll.
 * The ref never changes, so nothing re-renders through it.
 */
export const ChatPaneContext = createContext<RefObject<HTMLDivElement | null> | null>(null);

export function useChatPane() {
  return useContext(ChatPaneContext);
}

/** Where the reader is in the chat, and the way to another place in it. */
interface ChatPlace {
  atLatest: boolean;
  /** Lands `top` pixels down the chat (`useStickToBottom`). */
  jump: (top: number) => void;
}

/**
 * Apart from `ChatPaneContext`, because it changes as the reader leaves the
 * end and comes back: only what reads it re-renders then.
 */
export const ChatPlaceContext = createContext<ChatPlace | null>(null);

export function useChatPlace() {
  return useContext(ChatPlaceContext);
}
