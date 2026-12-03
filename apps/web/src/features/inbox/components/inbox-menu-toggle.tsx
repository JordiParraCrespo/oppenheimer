import { SidebarToggle } from '@oppenheimer/frontend-web';

/**
 * The Inbox's way into the phone's menu drawer, beside its list's title: the
 * Inbox has no sidebar, so on a phone this is the one way in. From 768px the
 * rail holds every list, and it is hidden. Every state of the list's head
 * (loading, failed, loaded) leads with it.
 */
export function InboxMenuToggle() {
  return <SidebarToggle className="-ml-1.5 md:hidden" />;
}
