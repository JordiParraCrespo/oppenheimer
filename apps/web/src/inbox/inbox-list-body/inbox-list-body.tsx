import { Button } from '@oppenheimer/design-system-web';
import { ErrorAlert, QueryState } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { InboxColumnHead } from './inbox-column-head';
import { InboxList } from './inbox-list';
import { InboxListSkeleton } from './inbox-list-skeleton';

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
            <InboxColumnHead />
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
