import {
  type ChatActivity,
  type ChatAsking,
  type ChatPicker,
  readAgentActivity,
  readAgentAsking,
  readAgentAtRest,
  readAgentFailure,
  readAgentPicker,
} from '@oppenheimer/frontend-consumer';
import type { Terminal } from '@xterm/xterm';
import { screenRows } from './screen-rows';
import { watchScreen } from './screen-watch';

/** Who hears what the agent's screen says of its work, and whose screen it is. */
export interface AgentActivityWatch {
  agent: string | undefined;
  /** What its spinner line says (`readAgentActivity`); none once it is gone. */
  onActivity: (activity: ChatActivity | null) => void;
  /** Whether it is back at its prompt (`readAgentAtRest`), and why its turn failed (`readAgentFailure`). */
  onAtRest: (atRest: boolean, failure: string | null) => void;
  /** The question it ends on (`readAgentAsking`); none when it asks nothing. */
  onAsking: (asking: ChatAsking | null) => void;
  /** How its question stands (`readAgentPicker`). */
  onPicker: (picker: ChatPicker | undefined) => void;
}

/** Reads the agent's screen off the grid as output lands, the way `agent` draws it. */
export function bindAgentActivity(
  term: Terminal,
  { agent, onActivity, onAtRest, onAsking, onPicker }: AgentActivityWatch,
): () => void {
  const stop = watchScreen(term, () => {
    const rows = screenRows(term);
    onActivity(readAgentActivity(rows, agent));
    onAtRest(readAgentAtRest(rows, agent), readAgentFailure(rows, agent));
    onAsking(readAgentAsking(rows, agent));
    onPicker(readAgentPicker(rows, agent));
  });
  return () => {
    stop();
    onActivity(null);
    onAtRest(false, null);
    onAsking(null);
    onPicker(undefined);
  };
}
