import { SidebarToggle } from '@oppenheimer/frontend-web';

/**
 * The phone's way into the menu drawer, beside the Inbox list's title: on a
 * phone the list is the page and its head is the page's top edge, so the
 * shell draws no bar above it (`bar: 'own-on-phone'`). From 768px the list
 * is the sidebar and the shell's bar holds the toggle, so this is hidden.
 * Every state of the list's head (loading, failed, loaded) leads with it.
 */
export function InboxMenuToggle() {
  return <SidebarToggle className="-ml-1.5 md:hidden" />;
}
