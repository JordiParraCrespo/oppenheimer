import { Button, cn } from '@oppenheimer/design-system-web';
import { ErrorAlert, QueryState } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { InboxCurrent } from './inbox-current';
import { InboxPaneBar } from './inbox-pane-bar';
import { InboxPaneSkeleton } from './inbox-pane-skeleton';

/**
 * The Inbox's reading pane, read under Suspense: the item in hand under the
 * page bar, which it draws in every state (the route's `bar: 'own'`). On a phone it shows only once an item is opened (`reading`).
 */
export function InboxReader({ reading }: { reading: boolean }) {
  const { t } = useTranslation();

  return (
    <section
      aria-label={t('inbox.pane.label')}
      className={cn('flex min-h-0 min-w-0 flex-1 flex-col', !reading && 'max-md:hidden')}
    >
      <QueryState>
        <QueryState.Pending>
          <InboxPaneSkeleton />
        </QueryState.Pending>
        <QueryState.Error>
          {(error, retry) => (
            <>
              <InboxPaneBar />
              <ErrorAlert
                error={error}
                fallback={t('inbox.list.failed')}
                className="mx-8 mt-6"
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
          <InboxCurrent />
        </QueryState.Data>
      </QueryState>
    </section>
  );
}
