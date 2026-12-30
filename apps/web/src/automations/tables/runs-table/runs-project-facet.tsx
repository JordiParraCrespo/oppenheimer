import { useProject, useProjectPicker } from '@oppenheimer/frontend-consumer/react';
import { useTranslation } from 'react-i18next';
import { SearchChoiceToken } from '../search-choice-token';
import { FacetFailure } from './facet-failure';
import { ALL_RUNS } from './lib/all-runs';
import { facetLabel } from './lib/facet-label';

/**
 * The runs list's Project facet: the projects are searched as the automations
 * are (`RunsAutomationFacet`), and a picked one is named from its own read too.
 */
export function RunsProjectFacet({
  value,
  onChange,
}: {
  value: string | null;
  onChange: (projectId: string | null) => void;
}) {
  const { t } = useTranslation();
  const picker = useProjectPicker(t('projects.unassigned'));
  const projects = picker.items.filter((project) => !project.isUnassigned);
  const picked = useProject(value ?? undefined);
  const all = t('automations.runs.allProjects');
  const unread = t('common.projectPicker.unread');
  // The first read that failed, with the words for it: the options, then the pick.
  const failure = [
    {
      failed: Boolean(picker.failed),
      text: t('automations.runs.projectsFailed'),
      retry: picker.retry,
    },
    { failed: value !== null && picked.isError, text: unread, retry: picked.refetch },
  ].find((read) => read.failed);

  return (
    <SearchChoiceToken
      label={facetLabel(value === null ? null : picked, all, unread)}
      value={value ?? ALL_RUNS}
      dirty={value !== null}
      searchPlaceholder={t('common.search.projects')}
      emptyText={(typed) => t('common.search.noMatch', { query: typed })}
      search={{
        onQueryChange: picker.search,
        loading: picker.loading,
        loadingText: t('common.projectPicker.loading'),
        more: picker.more > 0 ? t('common.projectPicker.more', { count: picker.more }) : undefined,
      }}
      failed={failure ? <FacetFailure text={failure.text} onRetry={failure.retry} /> : undefined}
      options={[
        { value: ALL_RUNS, label: all },
        ...projects.map((project) => ({ value: project.id, label: project.name })),
      ]}
      onValueChange={(next) => onChange(next === ALL_RUNS ? null : next)}
    />
  );
}
