import { SessionList, useNow } from '@oppenheimer/design-system-web';
import type { SessionEntity } from '@oppenheimer/frontend-consumer';
import { CORE_CONFIG } from '@oppenheimer/frontend-core/config';
import { type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { attentionFor } from '../lib/session-run-state';
import { descendantsOf, type SessionNode, sessionTree } from '../lib/session-tree';
import { SessionRow } from './session-row';

/**
 * A group's rows, under a project or under Pinned. It owns the ages' clock,
 * ticking once a minute: every row redraws on the tick, because every age may
 * have moved, and the group's header around them does not.
 *
 * A session another session's agent started is drawn under it
 * (`sessionTree`). Its parent folds it away and back; a folded parent wears
 * the amber dot while one of its children waits on the reader, so a fold
 * never hides a question. The folds are this list's, open by default, and
 * forgotten with it: a child is work in flight, worth seeing when it starts.
 * A child row does not drag, so it is never pulled away from its parent.
 */
export function SessionRows({
  sessions,
  dragDisabled = false,
  onShare,
  onDelete,
  onWrite,
}: {
  sessions: SessionEntity[];
  dragDisabled?: boolean;
  onShare: (session: SessionEntity) => void;
  onDelete: (session: SessionEntity) => void;
  onWrite: (error: Error | null) => void;
}) {
  const { t } = useTranslation();
  const now = useNow(CORE_CONFIG.clock.everyMinuteMs);
  const [folded, setFolded] = useState<ReadonlySet<string>>(() => new Set());

  function rows(node: SessionNode): ReactNode[] {
    const { session, depth, children } = node;
    const open = !folded.has(session.id);
    const hiddenNeedsYou =
      !open && descendantsOf(node).some((child) => attentionFor(child) === 'needs-you');
    const row = (
      <SessionRow
        key={session.id}
        session={session}
        now={now}
        depth={depth}
        fold={
          children.length > 0
            ? {
                open,
                label: t(open ? 'sessions.sidebar.hideChildren' : 'sessions.sidebar.showChildren', {
                  count: descendantsOf(node).length,
                }),
                onOpenChange: (next) =>
                  setFolded((current) => {
                    const changed = new Set(current);
                    if (next) changed.delete(session.id);
                    else changed.add(session.id);
                    return changed;
                  }),
              }
            : undefined
        }
        childNeedsYou={hiddenNeedsYou}
        onShare={onShare}
        dragDisabled={dragDisabled || depth > 0}
        onDelete={onDelete}
        onWrite={onWrite}
      />
    );
    return open ? [row, ...children.flatMap(rows)] : [row];
  }

  return <SessionList>{sessionTree(sessions).flatMap(rows)}</SessionList>;
}
