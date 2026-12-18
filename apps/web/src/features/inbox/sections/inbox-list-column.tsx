import { cn } from '@oppenheimer/design-system-web';
import { useTranslation } from 'react-i18next';
import { InboxListBody } from '@/features/inbox/sections/inbox-list-body';

/**
 * The Inbox's list on a phone, where it takes the width and gives way to the
 * reading pane once an item is opened (`reading`). From 768px the list is the
 * console's sidebar (`InboxSidebar`), as every other page's list is.
 */
export function InboxListColumn({ reading }: { reading: boolean }) {
  const { t } = useTranslation();

  return (
    <aside
      aria-label={t('inbox.title')}
      className={cn('flex min-h-0 w-full shrink-0 flex-col', reading && 'hidden')}
    >
      <InboxListBody />
    </aside>
  );
}
