import { Skeleton } from '@oppenheimer/design-system-web';
import { LoadingStatus } from '@oppenheimer/frontend-web';
import { TerminalColumn } from '../components/terminal-column';

/**
 * A stopped session on its way back, in its terminal's place: the ghost of a
 * few lines, in the grid's own column. It is all that shows on Terminal, and
 * for an agent with no chat, from Restart until the terminal prints again. The chat has
 * a ghost of its own (`SessionChatLoading`).
 */
export function TerminalSkeleton() {
  return (
    <TerminalColumn aria-busy data-slot="terminal-loading" className="py-4">
      <LoadingStatus />
      <div className="flex flex-col gap-2.5">
        <Skeleton shape="sm" className="h-3 w-48" />
        <Skeleton shape="sm" className="h-3 w-80 max-w-full opacity-80" />
        <Skeleton shape="sm" className="h-3 w-64 opacity-60" />
        <Skeleton shape="sm" className="h-3 w-72 max-w-full opacity-40" />
        <Skeleton shape="sm" className="h-3 w-40 opacity-20" />
      </div>
    </TerminalColumn>
  );
}
