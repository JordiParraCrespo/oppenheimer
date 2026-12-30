import type { BoardFilter } from '@oppenheimer/frontend-consumer';
import { OpenTaskDialog } from './open-task';

/**
 * New task and Edit task, open while the screen's address says `?task=`:
 * `new`, or a task's id, which is the link the session header's "Back to
 * task" sends. The board and To do both open it in place, so saving leaves
 * you where you were; `filter` files a new task where the board is
 * narrowed. Another task in the address is a fresh dialog.
 */
export function TaskDialog({
  open,
  filter,
  onClose,
  onStartSession,
}: {
  open: string | undefined;
  filter?: BoardFilter;
  onClose: () => void;
  onStartSession: (taskId: string) => void;
}) {
  if (!open) return null;
  return (
    <OpenTaskDialog
      key={open}
      open={open}
      filter={filter}
      onClose={onClose}
      onStartSession={onStartSession}
    />
  );
}
