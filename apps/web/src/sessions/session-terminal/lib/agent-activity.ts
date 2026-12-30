import {
  type ChatActivity,
  readAgentActivity,
  readAgentAtRest,
} from '@oppenheimer/frontend-consumer';
import type { Terminal } from '@xterm/xterm';
import { screenRows } from './screen-rows';
import { watchScreen } from './screen-watch';

/** Who hears what the agent's screen says of its work, and whose screen it is. */
export interface AgentActivityWatch {
  agent: string | undefined;
  /** What its spinner line says (`readAgentActivity`); none once it is gone. */
  onActivity: (activity: ChatActivity | null) => void;
  /** Whether it is back at its prompt (`readAgentAtRest`). */
  onAtRest: (atRest: boolean) => void;
}

/** Reads the agent's screen off the grid as output lands, the way `agent` draws it. */
export function bindAgentActivity(
  term: Terminal,
  { agent, onActivity, onAtRest }: AgentActivityWatch,
): () => void {
  const stop = watchScreen(term, () => {
    const rows = screenRows(term);
    onActivity(readAgentActivity(rows, agent));
    onAtRest(readAgentAtRest(rows, agent));
  });
  return () => {
    stop();
    onActivity(null);
    onAtRest(false);
  };
}
