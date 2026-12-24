import type { InboxItem } from '@oppenheimer/frontend-consumer';
import { useMultiSelection } from '@oppenheimer/frontend-web';
import { useState } from 'react';
import { useInboxSelectKeys } from '../../hooks/use-inbox-keys';
import type { useInboxMarks } from '../../hooks/use-inbox-marks';
import type { InboxMarkActionName } from '../../lib/inbox-mark-actions';

/**
 * Picking items for a bulk action: Select (the head's button) shows every
 * row's checkbox before anything is checked; checking a row does as much on
 * its own. X checks the item on the deck (`current`), or unchecks it, as a
 * mail client does; an action on what is picked, or Escape, leaves selecting.
 */
export function useInboxSelecting({
  open,
  current,
  marks,
}: {
  open: readonly InboxItem[];
  current: InboxItem | null;
  marks: ReturnType<typeof useInboxMarks>;
}) {
  const selection = useMultiSelection(open.map((item) => item.key));
  const picked = open.filter((item) => selection.has(item.key));
  const [selectMode, setSelectMode] = useState(false);
  const selecting = selectMode || selection.any;
  const leave = () => {
    selection.clear();
    setSelectMode(false);
  };
  useInboxSelectKeys({
    onToggle: current ? () => selection.toggle(current.key, !selection.has(current.key)) : null,
    onLeave: selecting ? leave : null,
  });

  return {
    selection,
    picked,
    selecting,
    start: () => setSelectMode(true),
    leave,
    act: (action: InboxMarkActionName) => {
      marks.apply(action, picked);
      leave();
    },
  };
}
