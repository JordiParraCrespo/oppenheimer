import { useSubscription } from '@oppenheimer/frontend-core/react';
import { identityKey } from '../../lib/identity-key';
import { onTerminalRequest, takeTerminalInput } from '../../lib/terminal-requests';

/** The session and window whose asked-for input a terminal runs. */
export interface TerminalRequests {
  sessionId: string;
  window: number;
}

/**
 * Input asked of a terminal from outside it (`requestTerminal`), sent once it
 * is `ready`, and again whenever one is asked after.
 */
export function useTerminalRequests(
  requests: TerminalRequests | undefined,
  ready: boolean,
  send: (input: string) => void,
): void {
  const sessionId = requests?.sessionId;
  const window = requests?.window;
  const hearing = ready && sessionId !== undefined && window !== undefined;
  useSubscription(hearing ? identityKey(sessionId, window) : null, () => {
    if (sessionId === undefined || window === undefined) return;
    const run = () => {
      const input = takeTerminalInput(sessionId, window);
      if (input) send(input);
    };
    run();
    return onTerminalRequest((asked) => {
      if (asked === sessionId) run();
    });
  });
}
