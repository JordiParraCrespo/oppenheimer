import { windowAgent } from '@oppenheimer/frontend-consumer';
import {
  useCloseSessionWindow,
  useOpenSessionWindow,
  useSessionWindows,
} from '@oppenheimer/frontend-consumer/react';
import { type SideEngine } from '../../../lib/side-pane';

/**
 * The session's shells, as the side pane opens and closes them on its host:
 * the windows past the agent's, a plain shell (`newTerminal`) or a second
 * agent in the same worktree (`startAgent`), each shown through `onOpened`
 * once the host has it. `opening` is what is on its way.
 */
export function useSideWindows(
  sessionId: string,
  hostId: string | null,
  onOpened: (window: number) => void,
) {
  // A session a host started has shells beside its agent; a cloud one has none.
  const windows = useSessionWindows(hostId !== null ? sessionId : undefined);
  const openWindow = useOpenSessionWindow();
  const closeWindow = useCloseSessionWindow();
  const shells = (windows.data?.windows ?? []).filter((window) => !window.agent);
  const opened = {
    onSuccess: (answer: { window: { index: number } }) => onOpened(answer.window.index),
  };

  return {
    shells: shells.map((window) => window.index),
    /** Whether the host listed its windows, so it can open more. */
    listed: windows.data?.state === 'listed',
    listError: windows.error,
    relist: () => windows.refetch(),
    /** The agent the window runs; null for a plain shell. */
    agentIn: (index: number) => {
      const name = shells.find((window) => window.index === index)?.name;
      return name ? windowAgent(name) : null;
    },
    newTerminal: () => openWindow.mutate({ sessionId }, opened),
    startAgent: (engine: SideEngine) =>
      openWindow.mutate(
        {
          sessionId,
          agent: engine.agent,
          ...(engine.model ? { model: engine.model } : {}),
          ...(engine.effort ? { effort: engine.effort } : {}),
          ...(engine.permission ? { permission: engine.permission } : {}),
          ...(engine.prompt ? { prompt: engine.prompt } : {}),
        },
        opened,
      ),
    opening: openWindow.isPending ? (openWindow.variables?.agent ?? 'shell') : null,
    openError: openWindow.error,
    /** Whether what failed to open was an agent, not a shell. */
    openedAgent: Boolean(openWindow.variables?.agent),
    dismissOpenError: () => openWindow.reset(),
    close: (window: number) => closeWindow.mutate({ sessionId, window }),
    closeError: closeWindow.error,
    dismissCloseError: () => closeWindow.reset(),
  };
}
