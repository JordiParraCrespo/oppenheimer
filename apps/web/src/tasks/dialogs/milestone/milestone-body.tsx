import { Button } from '@oppenheimer/design-system-web';
import { ErrorAlert, LoadingStatus } from '@oppenheimer/frontend-web';
import type { ComponentProps } from 'react';
import { useTranslation } from 'react-i18next';
import type { GatedRead } from '../../lib/read-gate';
import { MilestoneForm } from './milestone-form';

/**
 * The dialog's body: the form once the reads it opens on answer, and the one
 * that failed, with Retry, in its place or above it once it is drawn.
 */
export function MilestoneBody({
  drawn,
  waiting,
  failed,
  ...form
}: {
  drawn: boolean;
  waiting: boolean;
  failed: GatedRead | undefined;
} & ComponentProps<typeof MilestoneForm>) {
  const { t } = useTranslation();
  return (
    <>
      {waiting ? <LoadingStatus /> : null}
      {failed ? (
        <ErrorAlert
          error={failed.error}
          fallback={t('tasks.milestone.loadFailed')}
          action={
            <Button variant="ghost" size="sm" onClick={() => void failed.refetch()}>
              {t('common.retry')}
            </Button>
          }
        />
      ) : null}
      {drawn ? <MilestoneForm {...form} /> : null}
    </>
  );
}
