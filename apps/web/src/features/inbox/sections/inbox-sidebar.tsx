import { useSidebar } from '@oppenheimer/design-system-web';
import { InboxListBody } from '@/features/inbox/sections/inbox-list-body';

/**
 * The Inbox's list in the console's sidebar from 768px: the sidebar every
 * other page lists in, at its width and on its surface, with the account row
 * at its foot. On a phone the sidebar is the menu drawer and the list is the
 * page's own column (`InboxListColumn`), so this draws nothing there, and the
 * list (with its keys) is mounted once.
 */
export function InboxSidebar() {
  const { isMobile } = useSidebar();
  if (isMobile) return null;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <InboxListBody />
    </div>
  );
}
