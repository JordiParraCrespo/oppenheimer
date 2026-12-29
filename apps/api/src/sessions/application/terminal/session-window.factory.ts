import type { SessionTerminalWindow } from '@oppenheimer/shared';
import type { SessionWindowListing } from './session-windows.port';

/** One window the runner listed: window 0 is the session's agent, the rest shells or a second agent named after it. */
export function sessionWindowOf(window: SessionWindowListing): SessionTerminalWindow {
  const agent = window.index === 0;
  return {
    index: window.index,
    name: window.name || (agent ? 'agent' : 'shell'),
    agent,
    ...(window.agentMissing ? { agentMissing: window.agentMissing } : {}),
  };
}
