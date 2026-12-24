import type { useRowMenu } from '@oppenheimer/design-system-web';
import type { SessionEntity } from '@oppenheimer/frontend-consumer';
import { useAcknowledgeSessionReport } from '@oppenheimer/frontend-consumer/react';
import type { MouseEvent } from 'react';
import type { useSessionSelected } from '../../../hooks/use-session-selection';
import type { useSessionUnread } from '../../../hooks/use-session-unread';
import { clickPick } from '../../../lib/session-selection';
import type { foldedRowAttention } from '../../lib/session-tree';

/**
 * What pressing a session's row does. A click opens it and reads it, or picks
 * it: with ⌘, Ctrl or Shift, and any click while something is picked. A
 * right-click opens the row's own menu, not the browser's; while the list is
 * selecting, the picked rows' menu, this row picked with them.
 */
export function useRowPress({
  session,
  attention,
  unread,
  selection,
  menu,
}: {
  session: SessionEntity;
  /** The dot the row draws. */
  attention: ReturnType<typeof foldedRowAttention>;
  unread: ReturnType<typeof useSessionUnread>;
  selection: ReturnType<typeof useSessionSelected>;
  menu: ReturnType<typeof useRowMenu>;
}) {
  const acknowledge = useAcknowledgeSessionReport();

  // Runs before the link's own click, which stands down on a prevented one.
  function onClick(event: MouseEvent) {
    const how = clickPick(event, selection.selecting);
    if (how) {
      event.preventDefault();
      selection.pick(how);
      return;
    }
    // Opening it reads it: the dot goes on the click, not once the pane
    // has loaded and the API has answered. The pane does the same for a
    // session opened any other way.
    if (session.cloud?.url) return;
    if (attention === 'done') acknowledge.mutate(session.id);
    if (unread.unread) unread.setUnread(false);
  }

  function onSelectionMenu(event: MouseEvent) {
    event.preventDefault();
    if (!selection.selected) selection.pick('toggle');
    selection.openMenu({ x: event.clientX, y: event.clientY });
  }

  return {
    onClick,
    onContextMenu: selection.selecting ? onSelectionMenu : menu.onContextMenu,
  };
}
