import { createContext, useContext } from 'react';

/**
 * Where a bot's chat pins the live line of the turn the bot is on: a slot
 * right above the composer, outside the scrolling transcript, so the line is
 * the chat's last whatever room the transcript leaves under its last turn.
 * `null` where no chat provides one; the line then stands at the
 * transcript's foot.
 */
export const LiveLineDockContext = createContext<HTMLElement | null>(null);

export function useLiveLineDock() {
  return useContext(LiveLineDockContext);
}
