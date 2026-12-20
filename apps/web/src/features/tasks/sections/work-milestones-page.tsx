import { useSuspenseWorkMilestones } from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert, useSearchPage } from '@oppenheimer/frontend-web';
import { Link } from '@tanstack/react-router';
import { useDeferredValue } from 'react';
import { useTranslation } from 'react-i18next';
import { WorkMilestoneList } from '../components/work-milestone-list';
import { usePlanLinks } from '../hooks/use-plan-links';
import { useWorkMilestonesQuery } from '../hooks/use-work-milestones-query';

/**
 * The page of open milestones the address asks for, as the API answered it.
 * The page is deferred, so the one on screen stays while the next loads; a
 * refetch that fails keeps it and says so above it.
 */
export function WorkMilestonesPage({ locale }: { locale: string }) {
  const { t } = useTranslation();
  const query = useDeferredValue(useWorkMilestonesQuery());
  const { data, error } = useSuspenseWorkMilestones(query);
  const { setPage } = useSearchPage();
  const links = usePlanLinks();
  return (
    <>
      <ErrorAlert error={error} fallback={t('analytics.work.milestones.loadFailed')} />
      <WorkMilestoneList
        page={data}
        locale={locale}
        onPage={setPage}
        milestoneLink={(milestone, label) => (
          <Link
            to="/plan"
            search={links.searchOf(milestone.projectId, milestone.milestoneId)}
            className="hover:underline"
          >
            {label}
          </Link>
        )}
      />
    </>
  );
}
