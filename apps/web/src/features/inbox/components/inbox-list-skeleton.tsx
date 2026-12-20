import {
  cn,
  IconButton,
  InboxItemSkeleton,
  InboxList,
  useIsMobile,
} from '@oppenheimer/design-system-web';
import { SlidersVertical } from '@oppenheimer/design-system-web/icons';
import { LoadingStatus, SidebarSearchField } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { useInboxHeadControl } from '../hooks/use-inbox-head-control';
import { InboxColumnHead } from './inbox-column-head';

/**
 * The list column while the Inbox loads: its head written with no count and
 * the filter button there, disabled; the real search field, inert, in the
 * band it sits in; and a mail row's shape per item it usually holds.
 */
export function InboxListSkeleton() {
  const { t } = useTranslation();
  const phone = useIsMobile();
  const control = useInboxHeadControl();

  return (
    <div aria-busy className="flex min-h-0 flex-1 flex-col">
      <LoadingStatus />
      <InboxColumnHead>
        <IconButton size={control} variant="quiet" aria-label={t('inbox.filter.label')} disabled>
          <SlidersVertical />
        </IconButton>
      </InboxColumnHead>
      <div inert className={cn('shrink-0 pb-1.5', phone && 'pt-2.5')}>
        <SidebarSearchField
          value=""
          onChange={() => {}}
          label={t('inbox.list.search')}
          clearLabel={t('inbox.list.clearSearch')}
        />
      </div>
      <InboxList className="px-2">
        {[0, 1, 2, 3].map((index) => (
          <InboxItemSkeleton key={index} index={index} />
        ))}
      </InboxList>
    </div>
  );
}
