import { InboxListHead, SidebarListHead, useIsMobile } from '@oppenheimer/design-system-web';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { InboxMenuToggle } from './inbox-menu-toggle';

/**
 * The head of the Inbox's list in every state (loading, failed, loaded). From
 * 768px the list is the console's sidebar, so it is headed as every sidebar
 * list is (`SidebarListHead`, as Sessions and Bots): the name, how many are
 * unread, and the list's buttons. On a phone the list is the page and its
 * head is the page's top edge, leading with the menu toggle.
 */
export function InboxColumnHead({ unread, children }: { unread?: number; children?: ReactNode }) {
  const { t } = useTranslation();
  const phone = useIsMobile();

  if (phone) {
    return (
      <InboxListHead
        leading={<InboxMenuToggle />}
        title={t('inbox.title')}
        count={unread ? t('inbox.list.unread', { count: unread }) : undefined}
      >
        {children}
      </InboxListHead>
    );
  }
  return (
    <SidebarListHead
      label={<h1 className="font-normal text-fg-muted">{t('inbox.title')}</h1>}
      count={
        unread ? <span title={t('inbox.list.unread', { count: unread })}>{unread}</span> : undefined
      }
    >
      {children}
    </SidebarListHead>
  );
}
