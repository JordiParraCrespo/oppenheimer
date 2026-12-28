import { Button, FacetSelect, SearchableFacetMultiSelect } from '@oppenheimer/design-system-web';
import { CircleCheck, Layers, UserRound } from '@oppenheimer/design-system-web/icons';
import {
  useProjectPicker,
  useProjects,
  useProjectsBySlugs,
} from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert, ProjectFacet, projectParamOf } from '@oppenheimer/frontend-web';
import { TASK_ORIGINS, TASK_STATUSES } from '@oppenheimer/shared/schemas/task';
import { getRouteApi } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import {
  CALENDAR_LAYERS,
  type CalendarSearch,
  offParamOf,
  shownLayers,
  statusParamOf,
} from '../../lib/calendar-search';
import { useCalendarScope } from './hooks/use-calendar-scope';

const calendar = getRouteApi('/_authenticated/plan/calendar');

/** The facets' first option: nothing narrowed. */
const ALL = 'all';

/**
 * The calendar's filter row: Kind (the same switch as the sidebar's
 * Calendars), Project, Status and Added by, each kept in the address so a
 * link shows the same calendar, and Clear while any narrows it. Project
 * narrows tasks and automation runs; Status and Added by narrow tasks;
 * events have none of the three, so only Kind hides them.
 */
export function CalendarFilters() {
  const { t } = useTranslation();
  const { slugs, statuses, origin } = useCalendarScope();
  const off = calendar.useSearch({ select: (search) => search.off });
  const { data: walk } = useProjects();
  // The picks by slug, so one past the walk is still named once the search clears.
  const pickedRead = useProjectsBySlugs(slugs);
  const picked = pickedRead.data;
  // The calendar narrows by these ids, so a failed read is said, never drawn as nothing.
  const pickedFailed = slugs.length > 0 && pickedRead.isError && picked === undefined;
  // allow(failure-drawn-as-empty): the pill lists its own search and says when that fails. The
  // walk adds the names of the picks, and No project where the search's page does not hold it.
  const projects = walk || picked ? [...(picked ?? []), ...(walk ?? [])] : undefined;
  const picker = useProjectPicker(t('common.projectFilter.none'));
  const navigate = calendar.useNavigate();
  const set = (next: Partial<CalendarSearch>) =>
    navigate({ search: (previous) => ({ ...previous, ...next }), replace: true });
  const kinds = shownLayers(off);
  const narrowed = kinds.length || slugs.length || statuses.length || origin;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <SearchableFacetMultiSelect
          variant="pill"
          label={t('calendar.filters.kind')}
          icon={<Layers />}
          searchPlaceholder={t('calendar.filters.searchKinds')}
          emptyText={(query) => t('common.search.noMatch', { query })}
          values={kinds}
          onValuesChange={(next) => set({ off: offParamOf(next) })}
          options={[
            { value: ALL, label: t('calendar.filters.allKinds') },
            ...CALENDAR_LAYERS.map((layer) => ({
              value: layer,
              label: t(`calendar.layers.${layer}`),
            })),
          ]}
        />
        <ProjectFacet
          projects={projects}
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
          values={slugs}
          onValuesChange={(next) => set({ project: projectParamOf(next) })}
        />
        <SearchableFacetMultiSelect
          variant="pill"
          label={t('calendar.filters.status')}
          icon={<CircleCheck />}
          searchPlaceholder={t('calendar.filters.searchStatuses')}
          emptyText={(query) => t('common.search.noMatch', { query })}
          values={statuses}
          onValuesChange={(next) => set({ status: statusParamOf(next) })}
          options={[
            { value: ALL, label: t('calendar.filters.allStatuses') },
            ...TASK_STATUSES.map((status) => ({
              value: status,
              label: t(`tasks.columns.${status}`),
            })),
          ]}
        />
        <FacetSelect
          variant="pill"
          label={t('calendar.filters.origin')}
          icon={<UserRound />}
          value={origin ?? ALL}
          onValueChange={(value) => set({ origin: TASK_ORIGINS.find((name) => name === value) })}
          options={[
            { value: ALL, label: t('calendar.filters.anyOrigin') },
            { value: 'person', label: t('calendar.filters.originPerson') },
            { value: 'agent', label: t('calendar.filters.originAgent') },
          ]}
        />
        {narrowed ? (
          <Button
            variant="ghost"
            size="sm"
            onClick={() =>
              set({ off: undefined, project: undefined, status: undefined, origin: undefined })
            }
          >
            {t('calendar.filters.clear')}
          </Button>
        ) : null}
      </div>
      <ErrorAlert
        error={pickedFailed ? pickedRead.error : null}
        fallback={t('calendar.filters.projectsFailed')}
        action={
          <Button variant="ghost" size="sm" onClick={() => void pickedRead.refetch()}>
            {t('common.retry')}
          </Button>
        }
      />
    </div>
  );
}
