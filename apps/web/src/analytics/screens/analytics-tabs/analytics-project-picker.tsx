import {
  Button,
  SearchableFacetSelect,
  type SearchListOption,
} from '@oppenheimer/design-system-web';
import type { ProjectEntity } from '@oppenheimer/frontend-consumer';
import { Navigate } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { narrowed } from '../../lib/analytics-page';
import { useAnalyticsProjectChoice } from './hooks/use-analytics-project-choice';

/** The picker's first option: every project. */
const ALL = 'all';

/**
 * The project beside the range: All projects, then the workspace's projects
 * in the order Plan lists them, the Unassigned one last as No project. The
 * API searches them as the reader types and says how many it left out; a
 * picked project is named from its own read, so it reads as picked whatever
 * page it is on, never as All projects. A project that is gone reads as All
 * projects and leaves the address, replaced so Back does not return to it. A
 * read that failed, the list's or the picked project's own, says so, with Try
 * again.
 */
export function AnalyticsProjectPicker() {
  const { t } = useTranslation();
  const { picker, picked, pickedFailed, retryPicked, projectId, gone, setProject } =
    useAnalyticsProjectChoice();
  // The project in the address, past the first page, whose own read failed: the
  // trigger names it as not loaded, so the list says why and reads it again.
  const unread = projectId !== undefined && !picked && pickedFailed;
  const labelOf = (row: ProjectEntity) =>
    row.isUnassigned ? t('analytics.project.none') : row.name;
  const listed = [...(picked ? [picked] : []), ...picker.items].filter(
    (row, index, all) => all.findIndex((other) => other.id === row.id) === index,
  );
  const options: SearchListOption[] = [
    { value: ALL, label: t('analytics.project.all') },
    ...listed
      .filter((row) => !row.isUnassigned)
      .map((row) => ({ value: row.id, label: labelOf(row) })),
    ...listed
      .filter((row) => row.isUnassigned)
      .map((row) => ({ value: row.id, label: labelOf(row) })),
  ];
  if (projectId !== undefined && !picked) {
    options.push({
      value: projectId,
      label: unread ? t('common.projectPicker.unread') : t('analytics.project.picked'),
      disabled: true,
    });
  }

  return (
    <>
      {gone ? (
        <Navigate
          to="."
          search={(previous: Record<string, unknown>) => narrowed(previous, { project: undefined })}
          replace
        />
      ) : null}
      <SearchableFacetSelect
        label={t('analytics.project.label')}
        options={options}
        value={projectId ?? ALL}
        onValueChange={(value) => setProject(value === ALL ? undefined : value)}
        searchPlaceholder={t('common.search.projects')}
        emptyText={(query) => t('common.search.noMatch', { query })}
        search={{
          onQueryChange: picker.search,
          loading: picker.loading,
          loadingText: t('analytics.project.loading'),
          more:
            picker.more > 0 ? t('common.projectPicker.more', { count: picker.more }) : undefined,
        }}
        failed={
          picker.failed || unread ? (
            <>
              {t('analytics.project.loadFailed')}
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  if (picker.failed) picker.retry();
                  if (unread) retryPicked();
                }}
              >
                {t('common.retry')}
              </Button>
            </>
          ) : undefined
        }
      />
    </>
  );
}
