import {
  Button,
  EmptyState,
  ProjectMilestoneRow,
  ProjectOverview,
  ProjectOverviewColumn,
  ProjectPanel,
  ProjectPanelEmpty,
  ProjectTaskRow,
} from '@oppenheimer/design-system-web';
import { Compass } from '@oppenheimer/design-system-web/icons';
import { useSuspenseProjectOverview } from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert, formatCalendarDay, useLocale } from '@oppenheimer/frontend-web';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { planProjectParam } from '../lib/project-links';
import {
  projectNeedsInputRows,
  projectOverviewTasks,
  projectTaskGroups,
} from '../lib/project-list';

/**
 * A project's page under Plan's Projects: its milestones with how far each
 * is, the sessions and tasks that wait on a person and the tasks in progress.
 * A milestone opens Milestones narrowed to the project, a session its page, a
 * task its dialog on the board.
 * It asks the API for the project's blocked tasks and those in progress, not
 * the whole list, under Suspense, in the screen's `QueryState`; a refetch
 * that fails, or a walk that could not reach every task, keeps the panels
 * and says so above them. A project that is gone says so.
 */
export function ProjectOverviewSection({ projectId }: { projectId: string }) {
  const { t } = useTranslation();
  const locale = useLocale();
  const read = useSuspenseProjectOverview(projectId);
  const { projects, milestones, sessions, error } = read;
  // The two walks hold only what the panels list; the groups sort them as they always did.
  const tasks = projectOverviewTasks(read.blocked, read.doing);
  const project = projects.find((row) => row.id === projectId);

  if (!project) {
    return (
      <EmptyState>
        <EmptyState.Header>
          <EmptyState.Media variant="icon">
            <Compass />
          </EmptyState.Media>
          <EmptyState.Description>{t('projects.detail.gone')}</EmptyState.Description>
        </EmptyState.Header>
        <EmptyState.Content>
          <Button variant="secondary" render={<Link to="/plan/projects" />}>
            {t('projects.detail.back')}
          </Button>
        </EmptyState.Content>
      </EmptyState>
    );
  }

  const own = milestones.filter((milestone) => milestone.projectId === projectId);
  const needsInput = projectNeedsInputRows(projectId, sessions, tasks);
  const { doing } = projectTaskGroups(projectId, tasks);
  const dueOf = (iso: string | null) => (iso ? formatCalendarDay(iso, locale) : undefined);
  const scope = { project: planProjectParam(project) };

  return (
    <>
      <ErrorAlert error={error} fallback={t('projects.detail.loadFailed')} />
      <ErrorAlert error={read.stoppedShort} fallback={t('projects.detail.loadFailed')} />
      <ProjectOverview>
        <ProjectOverviewColumn>
          <ProjectPanel label={t('projects.detail.milestones')}>
            {own.length === 0 ? (
              <ProjectPanelEmpty>{t('projects.detail.noMilestones')}</ProjectPanelEmpty>
            ) : (
              own.map((milestone) => (
                <ProjectMilestoneRow
                  key={milestone.id}
                  name={milestone.name}
                  done={milestone.doneCount}
                  total={milestone.totalCount}
                  render={<Link to="/plan" search={{ ...scope, milestone: milestone.id }} />}
                />
              ))
            )}
          </ProjectPanel>
        </ProjectOverviewColumn>
        <ProjectOverviewColumn>
          <ProjectPanel label={t('projects.detail.needsInput')}>
            {needsInput.length === 0 ? (
              <ProjectPanelEmpty>{t('projects.detail.nothingNeedsInput')}</ProjectPanelEmpty>
            ) : (
              needsInput.map((row) =>
                row.kind === 'session' ? (
                  <ProjectTaskRow
                    key={row.session.id}
                    state="needs-input"
                    reason={row.session.notice?.text ?? t('projects.detail.sessionWaiting')}
                    title={row.session.name}
                    render={
                      <Link to="/sessions/$sessionId" params={{ sessionId: row.session.id }} />
                    }
                  />
                ) : (
                  <ProjectTaskRow
                    key={row.task.id}
                    state="needs-input"
                    reason={row.task.blockedReason}
                    title={row.task.title}
                    due={dueOf(row.task.dueDate)}
                    render={<Link to="/plan" search={{ ...scope, task: row.task.id }} />}
                  />
                ),
              )
            )}
          </ProjectPanel>
          <ProjectPanel label={t('projects.detail.inProgress')}>
            {doing.length === 0 ? (
              <ProjectPanelEmpty>{t('projects.detail.nothingInProgress')}</ProjectPanelEmpty>
            ) : (
              doing.map((task) => (
                <ProjectTaskRow
                  key={task.id}
                  state="running"
                  title={task.title}
                  due={dueOf(task.dueDate)}
                  render={<Link to="/plan" search={{ ...scope, task: task.id }} />}
                />
              ))
            )}
          </ProjectPanel>
        </ProjectOverviewColumn>
      </ProjectOverview>
    </>
  );
}
