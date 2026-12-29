import { createContext, type MouseEvent, useContext } from 'react';

/** Opens a session beside the chat; null where the chat has no room of its own for one. */
export const SessionBesideContext = createContext<((sessionId: string) => void) | null>(null);

/**
 * What a link to a session needs: its address, and, in a chat that can show a
 * session beside it, the press that does. A press with a modifier, or in a
 * chat with no such place (a session's side pane, the Inbox), opens the
 * session's own page in a new tab, so the chat stays where it is.
 */
export function useSessionLink(sessionId: string) {
  const openBeside = useContext(SessionBesideContext);
  return {
    beside: openBeside !== null,
    link: {
      href: `/sessions/${encodeURIComponent(sessionId)}`,
      target: '_blank',
      rel: 'noopener',
      onClick: (event: MouseEvent) => {
        if (!openBeside || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        openBeside(sessionId);
      },
    },
  };
}
