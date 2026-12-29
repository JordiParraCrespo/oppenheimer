import {
  Button,
  Checkbox,
  EmptyState,
  ProjectCard,
  ProjectCardGrid,
  StatusDot,
  useDebouncedValue,
} from '@oppenheimer/design-system-web';
import { type ProjectEntity, sessionSearchOf } from '@oppenheimer/frontend-consumer';
import { useSessions, useSuspenseProjectFeed } from '@oppenheimer/frontend-consumer/react';
import { CORE_CONFIG } from '@oppenheimer/frontend-core/config';
import { BulkDeleteBar, ErrorAlert, LoadMore, useMultiSelection } from '@oppenheimer/frontend-web';
import { Link } from '@tanstack/react-router';
import { useDeferredValue, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DeleteProjectsDialog } from '../../dialogs/delete-projects';
import { projectRepositoriesLine, projectSessionStates } from '../../lib/project-list';

const STATUS_KEY = {
  'needs-input': 'projects.list.status.needsInput',
  running: 'projects.list.status.running',
  idle: 'projects.list.status.idle',
} as const;

/**
 * The workspace's projects as cards, in API order (newest first), a page at a
 * time with Load more under them: each one's name, its repositories, and
 * whether one of its sessions needs you or is at work. A card opens the
 * project's page. Unassigned is listed under its translated name. It reads
 * under Suspense, in the screen's `QueryState`; a refetch that fails keeps the
 * cards and says so above them, and a page that fails says so in place of
 * Load more, with Try again.
 *
 * Each card's checkbox (on hover, or on every card once one is picked) picks
 * it for a bulk delete; while any is picked, a click on a card toggles it
 * rather than opening it, and the selection bar at the foot deletes them all.
 * Unassigned and a project with an open session take no checkbox: the API
 * refuses to delete either, as the project dialog's Delete is off for them.
 *
 * `query` narrows the cards to those whose name or a repository matches, on
 * the API, once typing settles; the cards on screen stay until the answer
 * comes. A card it hides leaves the selection, so Select all and Delete only
 * reach the cards in view. The sessions behind each card's status are read on
 * their own: a card says Idle, and takes no checkbox, until they answer; a
 * read of them that failed is said above the cards with Retry, and the cards
 * then say no status at all.
 */
export function ProjectsList({ query = '', onNew }: { query?: string; onNew: () => void }) {
  const { t } = useTranslation();
  const term = useDeferredValue(
    useDebouncedValue(query.trim(), CORE_CONFIG.input.searchDebounceMs),
  );
  const list = useSuspenseProjectFeed(sessionSearchOf(term, t('projects.unassigned')));
  const projects = list.rows;
  // Narrowed to each project's status, so a poll that moves no card's status draws nothing.
  const sessionsRead = useSessions({ select: projectSessionStates });
  const read = sessionsRead.data;
  const nameOf = (project: ProjectEntity) =>
    project.isUnassigned ? t('projects.unassigned') : project.name;
  // Until the sessions answer, no card can say whether one of its sessions holds it.
  const pickable = read
    ? projects
        .filter((project) => !project.isUnassigned && !(project.id in read))
        .map((project) => project.id)
    : [];
  const selection = useMultiSelection(pickable);
  const [deleting, setDeleting] = useState<ProjectEntity[] | null>(null);
  // A sessions read that failed is said with Retry, never drawn as every project Idle.
  const sessionsFailed = sessionsRead.isError && read === undefined;
  const alert = (
    <>
      <ErrorAlert error={list.error} fallback={t('projects.list.loadFailed')} />
      <ErrorAlert
        error={sessionsFailed ? sessionsRead.error : null}
        fallback={t('projects.list.sessionsFailed')}
        action={
          <Button variant="ghost" size="sm" onClick={() => void sessionsRead.refetch()}>
            {t('common.retry')}
          </Button>
        }
      />
    </>
  );

  if (term && projects.length === 0) {
    return (
      <>
        {alert}
        <EmptyState>
          <EmptyState.Header>
            <EmptyState.Description>
              {t('common.search.noMatch', { query: term })}
            </EmptyState.Description>
          </EmptyState.Header>
        </EmptyState>
      </>
    );
  }

  if (projects.length === 0) {
    return (
      <>
        {alert}
        <EmptyState>
          <EmptyState.Header>
            <EmptyState.Art name="projects" />
            <EmptyState.Title>{t('projects.list.emptyTitle')}</EmptyState.Title>
            <EmptyState.Description>{t('projects.list.empty')}</EmptyState.Description>
          </EmptyState.Header>
          <EmptyState.Content>
            <Button onClick={onNew}>{t('projects.list.new')}</Button>
          </EmptyState.Content>
        </EmptyState>
      </>
    );
  }

  return (
    <>
      {alert}
      <ProjectCardGrid>
        {projects.map((project) => {
          const status = read?.[project.id] ?? 'idle';
          const name = nameOf(project);
          const canPick = pickable.includes(project.id);
          const picked = selection.has(project.id);
          return (
            <ProjectCard
              key={project.id}
              name={name}
              meta={projectRepositoriesLine(project) || t('projects.list.noRepositories')}
              status={
                sessionsFailed ? undefined : (
                  <StatusDot density="compact" state={status}>
                    {t(STATUS_KEY[status])}
                  </StatusDot>
                )
              }
              selected={picked}
              selecting={selection.any}
              select={
                canPick ? (
                  <Checkbox
                    checked={picked}
                    onCheckedChange={(on, details) =>
                      selection.check(project.id, on, details.event)
                    }
                    aria-label={t('projects.selection.selectOne', { name })}
                  />
                ) : undefined
              }
              // An unpickable card is not in the selection's keys, so it stays unpicked.
              onClick={(event) => selection.clickCard(project.id, event)}
              render={<Link to="/plan/projects/$projectId" params={{ projectId: project.id }} />}
            />
          );
        })}
      </ProjectCardGrid>
      <LoadMore
        list={list}
        label={t('projects.list.loadMore')}
        pendingLabel={t('projects.list.loadingMore')}
        failedFallback={t('projects.list.moreFailed')}
      />
      <BulkDeleteBar
        selection={selection}
        label={t('projects.selection.label')}
        count={t('projects.selection.count', { count: selection.keys.length })}
        onDelete={() => setDeleting(projects.filter((project) => selection.has(project.id)))}
      />
      {deleting ? (
        <DeleteProjectsDialog
          projects={deleting}
          onLeft={selection.keep}
          onClose={() => setDeleting(null)}
        />
      ) : null}
    </>
  );
}
