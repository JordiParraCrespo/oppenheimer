import { Button } from '@oppenheimer/design-system-web';
import { ErrorAlert, LoadingStatus } from '@oppenheimer/frontend-web';
import type { ComponentProps } from 'react';
import { useTranslation } from 'react-i18next';
import type { GatedRead } from '../../lib/read-gate';
import { MilestoneForm } from './milestone-form';

/** The dialog's body: the form once the reads it opens on answer, or the one that failed, with Retry. */
export function MilestoneBody({
  waiting,
  failed,
  ...form
}: {
  waiting: boolean;
  failed: GatedRead | undefined;
} & ComponentProps<typeof MilestoneForm>) {
  const { t } = useTranslation();
  if (waiting) return <LoadingStatus />;
  if (failed) {
    return (
      <ErrorAlert
        error={failed.error}
        fallback={t('tasks.milestone.loadFailed')}
        action={
          <Button variant="ghost" size="sm" onClick={() => void failed.refetch()}>
            {t('common.retry')}
          </Button>
        }
      />
    );
  }
  return <MilestoneForm {...form} />;
}
