import { InboxPosition, useIsMobile } from '@oppenheimer/design-system-web';
import { PageBar } from '@oppenheimer/frontend-web';
import type { ReactNode } from 'react';

/**
 * The Inbox's page bar from 768px, in every state of the reading pane: the
 * sidebar toggle every console page opens with, and on its right the item's
 * place in the list ("1 of 5") with the visit's progress along its foot. It
 * is the one bar over the deck, as every other page has one, rather than a
 * toolbar of the deck's own under the shell's. On a phone the deck's own
 * toolbar (Back, the place) heads it instead, so this draws nothing there.
 */
export function InboxPaneBar({ position, progress }: { position?: ReactNode; progress?: number }) {
  const phone = useIsMobile();
  if (phone) return null;
  return (
    <PageBar
      title={null}
      actions={position ? <InboxPosition position={position} progress={progress} /> : undefined}
      className="relative bg-transparent"
    />
  );
}
