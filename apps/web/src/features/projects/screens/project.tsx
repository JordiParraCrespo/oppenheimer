import {
  Button,
  EditorPageBack,
  PageHeader,
  PageHeaderRow,
  PillTab,
  PillTabs,
} from '@oppenheimer/design-system-web';
import { Settings2 } from '@oppenheimer/design-system-web/icons';
import { useProject } from '@oppenheimer/frontend-consumer/react';
import { AppError } from '@oppenheimer/frontend-core';
import { Link, useNavigate } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { useConsoleDialog } from '@/lib/console';
import { useProjectView } from '../hooks/use-project-view';
import { ProjectStatsRange } from '../sections/project-stats-range';
import { ProjectViewBody } from '../sections/project-view-body';

/**
 * A project's page, opened from its card on Plan's Projects: the way back to
 * the cards, the name, its settings (the console's project dialog), and its
 * Overview or its Stats (`?view=stats`, with the period beside the switch)
 * in `ProjectViewBody`. The name in the head is a plain read, so it never
 * blinks while a view loads.
 */
export function ProjectScreen({ projectId }: { projectId: string }) {
  const { t } = useTranslation();
  const dialogs = useConsoleDialog();
  const navigate = useNavigate();
  const { view, setView } = useProjectView();
  // Read by id: a link can name a project past the walk of every project.
  const projectRead = useProject(projectId);
  const project = projectRead.data;
  const name = project && (project.isUnassigned ? t('projects.unassigned') : project.name);
  // `…` while the name is on its way, and said when it failed: the overview below offers Retry,
  // and says when the project is gone.
  const gone = projectRead.error instanceof AppError && projectRead.error.status === 404;
  const title = name ?? (gone ? '' : projectRead.isError ? t('common.projectPicker.unread') : '…');

  return (
    <div className="flex flex-col gap-7">
      <div className="flex flex-col">
        <EditorPageBack render={<Link to="/plan/projects" />}>
          {t('projects.detail.back')}
        </EditorPageBack>
        <PageHeader>
          <PageHeaderRow
            size="display"
            title={title}
            actions={
              name ? (
                <Button
                  variant="secondary"
                  onClick={() =>
                    dialogs.open({
                      kind: 'project',
                      projectId,
                      onDeleted: () => navigate({ to: '/plan/projects' }),
                    })
                  }
                >
                  <Settings2 />
                  {t('projects.detail.settings')}
                </Button>
              ) : null
            }
          />
        </PageHeader>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <PillTabs
          value={view}
          onValueChange={(next) => setView(next === 'stats' ? 'stats' : 'overview')}
          aria-label={t('projects.detail.views')}
        >
          <PillTab value="overview">{t('projects.detail.overview')}</PillTab>
          <PillTab value="stats">{t('projects.detail.stats')}</PillTab>
        </PillTabs>
        {view === 'stats' ? (
          <span className="ml-auto">
            <ProjectStatsRange />
          </span>
        ) : null}
      </div>
      <ProjectViewBody projectId={projectId} view={view} />
    </div>
  );
}
