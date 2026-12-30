/** How many of the pane's heights above what the reader sees the earlier turns are asked for, as in the console. */
const PANES_AHEAD = 2;

/** Whether a reader `offset` below the top of the chat, in a pane this tall, is near enough to it to ask for the turns before. */
export const nearsTop = (offset: number, paneHeight: number): boolean =>
  offset < PANES_AHEAD * paneHeight;
