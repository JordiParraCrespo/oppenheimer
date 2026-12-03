import { GitPullRequest } from '@oppenheimer/design-system-mobile/icons';
import { PushedScreen, TabPlaceholder } from '@oppenheimer/frontend-mobile';
import { useTranslation } from 'react-i18next';

/**
 * Pull requests, pushed over the tabs from the menu drawer. The list comes in
 * a later slice; for now it says so.
 */
export function PullRequestsScreen() {
  const { t } = useTranslation();

  return (
    <PushedScreen title={t('nav.pullRequests')}>
      <TabPlaceholder icon={GitPullRequest} description={t('common.comingToMobile.pullRequests')} />
    </PushedScreen>
  );
}
