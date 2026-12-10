import type { ReactNode } from 'react';

/**
 * One of the task dialog's rows that lists things, Worked by and Sessions:
 * the label in the dialog's label column, and a stack of chips
 * ({@link TASK_DIALOG_CHIP}) and whatever follows them beside it.
 */
export function TaskDialogListRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[96px_1fr] items-start gap-3">
      <span className="pt-1 text-sm text-fg-muted">{label}</span>
      <div className="flex min-w-0 flex-col gap-1.5">{children}</div>
    </div>
  );
}

/** A chip of a {@link TaskDialogListRow}: one bot, one session. */
export const TASK_DIALOG_CHIP =
  'flex min-w-0 items-center gap-2 rounded-sm bg-hover-surface py-1 pr-1 pl-2 text-sm';
