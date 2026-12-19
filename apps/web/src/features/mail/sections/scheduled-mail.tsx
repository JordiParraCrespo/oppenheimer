import { Button, SettingsGroup, SettingsHeading } from '@oppenheimer/design-system-web';
import { useSuspenseScheduledMail } from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { ScheduledMailRow } from '@/features/mail/sections/scheduled-mail-row';

/**
 * The mail the reader's bots scheduled to send from their Gmail, soonest
 * first, each with Cancel until it goes. Nothing is drawn while none waits.
 * Read under Suspense, in the screen's `QueryState`, from the API's first
 * page; Load later sends reads the next one under it, and a page that fails
 * says so there, with Try again, and keeps the rows already read. A refetch
 * that fails keeps the rows and says so.
 */
export function ScheduledMail() {
  const { t } = useTranslation();
  const { sends, hasMore, loadMore, loadingMore, moreError, error } = useSuspenseScheduledMail();
  if (sends.length === 0 && !hasMore && !error) return null;
  return (
    <div className="mt-8 flex flex-col gap-3">
      <SettingsHeading>{t('settings.mail.scheduledTitle')}</SettingsHeading>
      <ErrorAlert error={error} fallback={t('settings.mail.scheduledLoadFailed')} />
      <SettingsGroup>
        {sends.map((send) => (
          <ScheduledMailRow key={send.id} send={send} />
        ))}
      </SettingsGroup>
      {moreError ? (
        <ErrorAlert
          error={moreError}
          fallback={t('settings.mail.laterFailed')}
          action={
            <Button size="sm" variant="outline" onClick={loadMore}>
              {t('common.retry')}
            </Button>
          }
        />
      ) : hasMore ? (
        <Button
          variant="ghost"
          size="sm"
          className="self-start"
          pending={loadingMore}
          pendingLabel={t('settings.mail.loadingLater')}
          onClick={loadMore}
        >
          {t('settings.mail.loadLater')}
        </Button>
      ) : null}
    </div>
  );
}
