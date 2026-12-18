import { useSidebar } from '@oppenheimer/design-system-web';
import { useFeatureFlag } from '@oppenheimer/frontend-core/react';
import { Navigate } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useInboxSearch } from '@/features/inbox/hooks/use-inbox-search';
import { InboxSlotsContext } from '@/features/inbox/hooks/use-inbox-slot';
import { useForgetVisitOnLeave } from '@/features/inbox/hooks/use-inbox-visit';
import { InboxListColumn } from '@/features/inbox/sections/inbox-list-column';
import { InboxReader } from '@/features/inbox/sections/inbox-reader';

/**
 * The Inbox, a page of its own and where the console opens: its list in the
 * console's sidebar and the deck in the pane, as a mail client; on a phone
 * the list is the page's own column, alone until an item is opened. Behind the `inbox` flag: switched off,
 * the address goes on to New session, where the console opened before.
 * `botChat` is a bot's chat as the route composes it, for a bot's notice to
 * open in place and be answered there; `sessionChat` is a session as its
 * own page streams it, for a session left unattended to be answered on its
 * card.
 */
export function InboxScreen({
  botChat,
  sessionChat,
}: {
  botChat?: (botId: string) => ReactNode;
  sessionChat?: (sessionId: string) => ReactNode;
}) {
  const enabled = useFeatureFlag('inbox');
  const { item } = useInboxSearch();
  const { isMobile } = useSidebar();
  useForgetVisitOnLeave();

  if (!enabled) return <Navigate to="/sessions/new" replace />;
  return (
    <InboxSlotsContext value={{ bot: botChat ?? null, session: sessionChat ?? null }}>
      <div className="flex min-h-0 flex-1">
        {isMobile ? <InboxListColumn reading={item !== null} /> : null}
        <InboxReader reading={item !== null} />
      </div>
    </InboxSlotsContext>
  );
}
