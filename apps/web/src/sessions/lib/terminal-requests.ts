import { Duration, Time } from '@oppenheimer/shared/time';
import { rememberSidePane, storedSidePane } from './side-pane';

/**
 * Asks a session's side pane to show one of its terminals, and that terminal
 * to run a command once its link is live: the Install of a pane whose agent
 * is not on the host (`SessionAgentMissing`), which sits beside the side
 * pane rather than inside it. The ask is kept until it is taken, so a side
 * pane that has not loaded yet opens on it, and a terminal still dialling
 * runs it when it connects. It is taken once: reopening the pane, or a
 * reconnect, does not run the command again. An ask no terminal takes within
 * {@link REQUEST_TTL} (the pane was closed, the window had gone) is
 * dropped, so it never lands later in whatever terminal reuses that index.
 */
const typing = new Map<string, { input: string; at: Time }>();

/** How long an ask waits for its terminal to go live. */
const REQUEST_TTL = Duration.seconds(30);

/** ^U: the shell drops a half-typed line before the command is typed after it. */
const CLEAR_LINE = '\x15';
const listeners = new Set<(sessionId: string) => void>();

const terminalKey = (sessionId: string, window: number) => `${sessionId}:${window}`;

/**
 * Show terminal `window` in `sessionId`'s side pane, and with `command` run it
 * there: on a cleared line, typed, then Enter.
 */
export function requestTerminal(sessionId: string, window: number, command?: string) {
  if (command) {
    typing.set(terminalKey(sessionId, window), {
      input: `${CLEAR_LINE}${command}\r`,
      at: Time.now(),
    });
  }
  rememberSidePane(sessionId, { ...storedSidePane(sessionId), active: `terminal:${window}` });
  for (const listener of listeners) listener(sessionId);
}

/** The input asked of terminal `window`, once: a second take finds nothing. */
export function takeTerminalInput(sessionId: string, window: number): string | undefined {
  const key = terminalKey(sessionId, window);
  const asked = typing.get(key);
  typing.delete(key);
  if (!asked || Time.now().since(asked.at).compareTo(REQUEST_TTL) > 0) return undefined;
  return asked.input;
}

/** Called with the session each time a terminal is asked for; returns the unsubscribe. */
export function onTerminalRequest(listener: (sessionId: string) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
