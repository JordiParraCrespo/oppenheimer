/**
 * What a part of the chat holds that must outlive it: the chat leaves with
 * each move to the terminal, and the pane, which makes this once, does not.
 * Written as the part leaves and read as it mounts, so a keystroke still
 * re-renders that part alone.
 */
export interface Kept<T> {
  keep: (value: T) => void;
  read: () => T;
}

export function createKept<T>(initial: T): Kept<T> {
  let held = initial;
  return {
    keep: (value) => {
      held = value;
    },
    read: () => held,
  };
}
