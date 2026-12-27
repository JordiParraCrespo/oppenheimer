import { Button } from '@oppenheimer/design-system-web';
import type { AnalyticsBreakdownGroup } from '@oppenheimer/frontend-consumer';
import { ErrorAlert } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';

/** The projects' names could not be read, with a way to read them again: said only over rows that are projects. */
export function ProjectNamesFailure({
  group,
  error,
  onRetry,
}: {
  group: AnalyticsBreakdownGroup;
  error: Error | null;
  onRetry: () => void;
}) {
  const { t } = useTranslation();
  if (group !== 'projects') return null;
  return (
    <ErrorAlert
      error={error}
      fallback={t('analytics.breakdown.namesFailed')}
      action={
        <Button variant="ghost" size="sm" onClick={onRetry}>
          {t('common.retry')}
        </Button>
      }
    />
  );
}
