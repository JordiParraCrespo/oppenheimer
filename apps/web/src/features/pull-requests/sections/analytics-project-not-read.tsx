import { Button, EmptyState } from '@oppenheimer/design-system-web';
import { GitPullRequest, Settings } from '@oppenheimer/design-system-web/icons';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';

/**
 * Why a project's period is empty before anything was read: it holds no
 * repository, or none the reader watches. Zeros there would read as a quiet
 * period, so this says which, and where to change it.
 */
export function ProjectNotRead({
  projectId,
  repositories,
}: {
  projectId: string;
  repositories: number;
}) {
  const { t } = useTranslation();
  const none = repositories === 0;
  return (
    <EmptyState>
      <EmptyState.Header>
        <EmptyState.Media variant="icon">
          <GitPullRequest />
        </EmptyState.Media>
        <EmptyState.Title>
          {t(none ? 'analytics.project.noRepositoriesTitle' : 'analytics.project.notWatchedTitle')}
        </EmptyState.Title>
        <EmptyState.Description>
          {none
            ? t('analytics.project.noRepositoriesDescription')
            : t('analytics.project.notWatchedDescription', { count: repositories })}
        </EmptyState.Description>
      </EmptyState.Header>
      <EmptyState.Content>
        {none ? (
          <Button
            variant="secondary"
            nativeButton={false}
            render={<Link to="/plan/projects/$projectId" params={{ projectId }} />}
          >
            {t('analytics.project.openProject')}
          </Button>
        ) : (
          <Button
            variant="secondary"
            nativeButton={false}
            render={<Link to="/settings/repositories" />}
          >
            <Settings />
            {t('analytics.project.watchRepositories')}
          </Button>
        )}
      </EmptyState.Content>
    </EmptyState>
  );
}
