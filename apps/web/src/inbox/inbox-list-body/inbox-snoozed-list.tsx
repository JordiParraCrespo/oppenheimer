import {
  Button,
  InboxList as InboxRows,
  InboxSnoozedRow,
  SidebarListHead,
} from '@oppenheimer/design-system-web';
import type { InboxItem } from '@oppenheimer/frontend-consumer';
import { dateFormatter, useLocale } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { inboxCopy } from '../lib/inbox-copy';

/** The snoozed items under the list, each with when it comes back and Bring back. */
export function InboxSnoozedList({
  snoozed,
  onBringBack,
}: {
  snoozed: readonly { item: InboxItem; until: Date }[];
  onBringBack: (item: InboxItem) => void;
}) {
  const { t } = useTranslation();
  const locale = useLocale();
  const until = dateFormatter(locale, { weekday: 'short', hour: '2-digit', minute: '2-digit' });
  return (
    <div>
      <SidebarListHead label={t('inbox.list.snoozed')} count={snoozed.length} className="mt-4" />
      <InboxRows className="px-2">
        {snoozed.map(({ item, until: back }) => (
          <InboxSnoozedRow
            key={item.key}
            title={inboxCopy(item, t).short}
            until={t('inbox.list.back', { when: until.format(back) })}
            action={
              <Button size="xs" variant="secondary" onClick={() => onBringBack(item)}>
                {t('inbox.list.bringBack')}
              </Button>
            }
          />
        ))}
      </InboxRows>
    </div>
  );
}
