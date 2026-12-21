import {
  Button,
  EmptyState,
  RoutineItem,
  SidebarEmptyRow,
  SidebarListHead,
} from '@oppenheimer/design-system-web';
import { AlarmClock } from '@oppenheimer/design-system-web/icons';
import { type AutomationEntity, missingProjectIds } from '@oppenheimer/frontend-consumer';
import {
  useProjectsByIds,
  useProjectsStoppedShort,
  useSuspenseAutomationFeed,
  useSuspenseProjects,
} from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert, LoadMore, SidebarSearchField } from '@oppenheimer/frontend-web';
import { Link, useRouterState } from '@tanstack/react-router';
import { startTransition, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useConsoleDialog } from '@/lib/console';
import { overviewTabOf } from '../lib/overview-tabs';
import { AutomationGroup } from './automation-group';

/**
 * The automations sidebar below New automation, in `AutomationsSidebar`'s
 * `QueryState.Data`: the projects head, the search, All, and a group per
 * project. It reads the projects and the automations under Suspense, and
 * holds what the groups share (the settled search, the folded groups); the
 * half-typed search, the minute clock and each row's route subscription live
 * lower, so a keystroke, a tick or a navigation does not redraw the list.
 *
 * The API searches and pages: the automations come a page at a time, oldest
 * first, and Load more under the groups reads the next. All counts every
 * automation the search keeps and the head every project with one, from the
 * API's answer; a group counts its own once every page is read. The search
 * is set in a transition, so the groups on screen stay while its answer loads.
 * Only a project with an automation has a group; the workspace's Unassigned
 * project never does, since an automation is always set up for a named one.
 * A refetch that fails keeps the groups and says so above them; a page that
 * fails says so under them, with Try again; a project past the walk that
 * cannot be read says so with Retry, since its automations have no group.
 */
export function AutomationsSidebarList() {
  const { t } = useTranslation();
  const [query, setQuery] = useState('');
  const term = query.trim();
  const feed = useSuspenseAutomationFeed(term);
  const { data: walked } = useSuspenseProjects();
  // More projects than the walk reads, or a page of it failed: the projects of the automations
  // listed are read by id past it, so none of them loses its group.
  const projectsShort = useProjectsStoppedShort();
  const farRead = useProjectsByIds(
    missingProjectIds(
      feed.rows.map((automation) => automation.projectId),
      walked,
    ),
  );
  const far = farRead.data ?? [];
  const named = [...walked, ...far].filter((row) => !row.isUnassigned);
  const owned = new Map<string, AutomationEntity[]>();
  for (const automation of feed.rows) {
    const items = owned.get(automation.projectId);
    if (items) items.push(automation);
    else owned.set(automation.projectId, [automation]);
  }
  const groups = named
    .filter((project) => owned.has(project.id))
    .map((project) => ({ project, items: owned.get(project.id) ?? [] }));
  const [closed, setClosed] = useState<string[]>([]);
  const dialogs = useConsoleDialog();
  const all = useRouterState({
    select: (state) => overviewTabOf(state.location.pathname) !== undefined,
  });

  return (
    <>
      <SidebarListHead label={t('automations.sidebar.projects')} count={feed.owners} />

      {feed.total || term ? (
        <SidebarSearchField
          // A transition: the groups on screen stay while the search's answer loads.
          onChange={(next) => startTransition(() => setQuery(next))}
          label={t('automations.sidebar.search')}
          clearLabel={t('automations.sidebar.clearSearch')}
        />
      ) : null}

      <ErrorAlert
        error={feed.error}
        fallback={t('automations.sidebar.loadFailed')}
        className="mx-3 mb-2"
      />

      <ErrorAlert
        error={projectsShort}
        fallback={t('common.projectPicker.failed')}
        className="mx-3 mb-2"
      />

      {/* The automations of a project past the walk have no group until it is read. */}
      <ErrorAlert
        error={farRead.isError && farRead.data === undefined ? farRead.error : null}
        fallback={t('common.projectPicker.failed')}
        action={
          <Button variant="ghost" size="sm" onClick={() => void farRead.refetch()}>
            {t('common.retry')}
          </Button>
        }
        className="mx-3 mb-2"
      />

      <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto pb-5">
        {term && !feed.total ? (
          <SidebarEmptyRow className="mt-2 ml-3.5">
            {t('automations.sidebar.noMatch', { query: term })}
          </SidebarEmptyRow>
        ) : null}
        {/* All is navigation, like New automation above it: the boundary's
            placeholder draws it too, with no count until the list answers. */}
        <div className="px-3 pt-2">
          <RoutineItem
            name={t('automations.sidebar.all')}
            icon={<AlarmClock />}
            meta={String(feed.total)}
            active={all}
            className="mb-1.5"
            render={<Link to="/automations" />}
          />
        </div>

        {!term && feed.total === 0 ? (
          <div className="px-3 pt-2">
            <EmptyState compact>
              <EmptyState.Header>
                <EmptyState.Description>
                  {t(
                    named.length
                      ? 'automations.sidebar.noAutomations'
                      : 'automations.sidebar.noProjects',
                  )}
                </EmptyState.Description>
              </EmptyState.Header>
            </EmptyState>
          </div>
        ) : (
          groups.map(({ project, items }) => (
            <AutomationGroup
              key={project.id}
              project={project}
              items={items}
              complete={!feed.hasMore}
              open={Boolean(term) || !closed.includes(project.id)}
              onOpenChange={(next) =>
                setClosed((current) =>
                  next ? current.filter((id) => id !== project.id) : [...current, project.id],
                )
              }
              onNew={(target) => dialogs.open({ kind: 'automation', projectId: target.id })}
            />
          ))
        )}
        <div className="flex flex-col px-3 pt-1">
          <LoadMore
            list={feed}
            label={t('automations.sidebar.loadMore', { count: feed.total - feed.rows.length })}
            pendingLabel={t('automations.sidebar.loadingMore')}
            failedFallback={t('automations.sidebar.moreFailed')}
          />
        </div>
      </div>
    </>
  );
}
