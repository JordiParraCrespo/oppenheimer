import { Button, InboxListHead } from '@oppenheimer/design-system-web';
import { ErrorAlert, QueryState } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { InboxListSkeleton } from '@/features/inbox/components/inbox-list-skeleton';
import { InboxMenuToggle } from '@/features/inbox/components/inbox-menu-toggle';
import { InboxList } from '@/features/inbox/sections/inbox-list';

/**
 * The Inbox's list read under Suspense, its head in every state: what the
 * console's sidebar holds from 768px, and the phone's list column below it.
 */
export function InboxListBody() {
  const { t } = useTranslation();

  return (
    <QueryState>
      <QueryState.Pending>
        <InboxListSkeleton />
      </QueryState.Pending>
      <QueryState.Error>
        {(error, retry) => (
          <>
            <InboxListHead leading={<InboxMenuToggle />} title={t('inbox.title')} />
            <ErrorAlert
              error={error}
              fallback={t('inbox.list.failed')}
              className="mx-3 mt-3"
              action={
                <Button variant="ghost" size="sm" onClick={retry}>
                  {t('common.retry')}
                </Button>
              }
            />
          </>
        )}
      </QueryState.Error>
      <QueryState.Data>
        <InboxList />
      </QueryState.Data>
    </QueryState>
  );
}
