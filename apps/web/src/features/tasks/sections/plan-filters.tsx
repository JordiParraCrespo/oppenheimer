import {
  Button,
  MilestoneGlyph,
  SearchableFacetSelect,
  Skeleton,
} from '@oppenheimer/design-system-web';
import {
  useMilestone,
  useMilestonePicker,
  useProjectPicker,
  useProjects,
  useProjectsBySlugs,
  useTaskBreakdown,
} from '@oppenheimer/frontend-consumer/react';
import {
  ErrorAlert,
  ProjectFacet,
  projectParamOf,
  UNASSIGNED_SLUG,
} from '@oppenheimer/frontend-web';
import { useNavigate, useRouterState } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { useScopeProject } from '../hooks/use-scope-project';
import { type PlanFilterView, rememberPlanFilters } from '../lib/plan-filter-memory';
import { planCounts } from '../lib/plan-scope';

/** The facets' first option: nothing narrowed. */
const ALL = 'all';

/** A set `pill` facet's frame, for a pick whose name has not answered yet. */
const PENDING_FACET =
  'inline-flex h-(--control-h-sm) shrink-0 items-center gap-1.75 rounded-pill bg-selected-surface px-3 text-selected-fg [&_svg]:size-3.25 [&_svg]:shrink-0';

/**
 * Plan's filter row (the 2026-10-13 `Tasks` frame): Project on the board and
 * on Milestones, Milestone on the board only, each with how many tasks it
 * holds, and Clear while either narrows the view. Both live in the address.
 * Project takes several picks (`?project=web,billing`); a milestone stays
 * picked while its project is one of them. Each pick is remembered on this
 * device, so the view comes back filtered (or cleared) the way it was left.
 * When the picked projects cannot be read, the row says so with Retry.
 */
export function PlanFilters({ view }: { view: PlanFilterView }) {
  // Only the board narrows by milestone.
  const showsMilestone = view === 'board';
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { slugs, projectIds } = useScopeProject();
  const milestoneId = useRouterState({
    select: (state) => {
      const value = (state.location.search as { milestone?: unknown }).milestone;
      return typeof value === 'string' ? value : undefined;
    },
  });
  const { data: walk } = useProjects();
  // The picks by slug, so one past the walk is still named once the search clears.
  const pickedRead = useProjectsBySlugs(slugs);
  const picked = pickedRead.data;
  // The view narrows by these ids, so a failed read is said, never drawn as no tasks.
  const pickedFailed = slugs.length > 0 && pickedRead.isError && picked === undefined;
  // allow(failure-drawn-as-empty): the pill lists its own search and says when that fails. The
  // walk adds the names of the picks, and No project where the search's page does not hold it.
  const projects = walk || picked ? [...(picked ?? []), ...(walk ?? [])] : undefined;
  const picker = useProjectPicker(t('common.projectFilter.none'));
  const { data: counts } = useTaskBreakdown({ select: planCounts });
  // The milestones of the picked projects, searched on the API; the pick read by id.
  const milestonePicker = useMilestonePicker(projectIds);
  const pickedMilestone = useMilestone(milestoneId);
  const milestone = pickedMilestone.data;
  const set = (search: { project?: string; milestone?: string }) => {
    // Remembered before the address moves: the route restores a remembered
    // filter into an address without one, and a Clear must not be undone.
    rememberPlanFilters(view, {
      project: projectParamOf(slugs),
      milestone: milestoneId,
      ...search,
    });
    return navigate({
      to: '.',
      search: (previous: Record<string, unknown>) => ({ ...previous, ...search }),
      replace: true,
    });
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <ProjectFacet
          projects={projects}
          values={slugs}
          total={counts?.all}
          counts={counts?.byProject}
          search={{
            projects: picker.items,
            query: picker.query,
            onQueryChange: picker.search,
            loading: picker.loading,
            more:
              picker.more > 0 ? t('common.projectPicker.more', { count: picker.more }) : undefined,
            failed: picker.failed ? (
              <>
                {t('common.projectPicker.failed')}
                <Button size="sm" variant="outline" onClick={picker.retry}>
                  {t('common.retry')}
                </Button>
              </>
            ) : undefined,
          }}
          onValuesChange={(next) => {
            const picked = new Set(
              [...(projects ?? []), ...picker.items]
                .filter((row) => next.includes(row.isUnassigned ? UNASSIGNED_SLUG : row.slug))
                .map((row) => row.id),
            );
            const keepMilestone =
              next.length === 0 ||
              !milestoneId ||
              (milestone !== undefined && picked.has(milestone.projectId));
            set({
              project: projectParamOf(next),
              milestone: keepMilestone ? milestoneId : undefined,
            });
          }}
        />
        {showsMilestone && milestoneId && milestone === undefined && !pickedMilestone.isError ? (
          <span aria-hidden className={PENDING_FACET}>
            <MilestoneGlyph />
            <Skeleton shape="sm" className="h-2.5 w-20" />
          </span>
        ) : showsMilestone ? (
          <SearchableFacetSelect
            variant="pill"
            label={t('tasks.filters.milestone')}
            icon={<MilestoneGlyph />}
            searchPlaceholder={t('common.search.milestones')}
            emptyText={(query) => t('common.search.noMatch', { query })}
            value={milestoneId ?? ALL}
            onValueChange={(value) => set({ milestone: value === ALL ? undefined : value })}
            search={{
              onQueryChange: milestonePicker.search,
              loading: milestonePicker.loading,
              loadingText: t('common.milestonePicker.loading'),
              more:
                milestonePicker.more > 0
                  ? t('common.milestonePicker.more', { count: milestonePicker.more })
                  : undefined,
            }}
            failed={
              milestonePicker.failed ? (
                <>
                  {t('common.milestonePicker.failed')}
                  <Button size="sm" variant="outline" onClick={milestonePicker.retry}>
                    {t('common.retry')}
                  </Button>
                </>
              ) : milestone === undefined && pickedMilestone.isError ? (
                <>
                  {t('common.milestonePicker.unread')}
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => void pickedMilestone.refetch()}
                  >
                    {t('common.retry')}
                  </Button>
                </>
              ) : undefined
            }
            options={[
              { value: ALL, label: t('tasks.filters.allMilestones') },
              // The pick stays named while the page answered does not hold it.
              ...(milestoneId && !milestonePicker.items.some((row) => row.id === milestoneId)
                ? [
                    {
                      value: milestoneId,
                      label: milestone?.name ?? t('common.milestonePicker.unread'),
                      count: counts ? (counts.byMilestone[milestoneId] ?? 0) : undefined,
                    },
                  ]
                : []),
              ...milestonePicker.items.map((row) => ({
                value: row.id,
                label: row.name,
                count: counts ? (counts.byMilestone[row.id] ?? 0) : undefined,
              })),
            ]}
          />
        ) : null}
        {slugs.length || (showsMilestone && milestoneId) ? (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => set({ project: undefined, milestone: undefined })}
          >
            {t('tasks.filters.clear')}
          </Button>
        ) : null}
      </div>
      <ErrorAlert
        error={pickedFailed ? pickedRead.error : null}
        fallback={t('tasks.filters.projectsFailed')}
        action={
          <Button variant="ghost" size="sm" onClick={() => void pickedRead.refetch()}>
            {t('common.retry')}
          </Button>
        }
      />
    </div>
  );
}
