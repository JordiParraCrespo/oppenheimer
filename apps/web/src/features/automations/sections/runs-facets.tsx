import { Button, useDebouncedCallback } from '@oppenheimer/design-system-web';
import {
  useAutomation,
  useAutomationOptions,
  useProjects,
} from '@oppenheimer/frontend-consumer/react';
import { CORE_CONFIG } from '@oppenheimer/frontend-core/config';
import { useLocale } from '@oppenheimer/frontend-web';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { SearchChoiceToken } from '../components/search-choice-token';
import { useRunsFilters } from '../hooks/use-runs-filters';
import { automationTriggerText } from '../lib/trigger-text';

const ALL = '__all__';

/**
 * The workspace-wide runs list's Automation and Project facets; an
 * automation's own page has neither, so `RunsTable` renders this only on the
 * Runs tab. The API searches the automations: the facet lists its first
 * matches for what was typed, once typing settles, and says how many more
 * there are to narrow down. The picked one is named from its own read, so a
 * pick past the first matches still reads by name. Neither read suspends:
 * the runs beside them do not wait on a facet. A read that fails says so in
 * its picker, with Try again, under "All" and whatever options it still has;
 * a picked automation whose own read failed says it was not loaded rather
 * than waiting on it for good.
 */
export function RunsFacets() {
  const { t } = useTranslation();
  const locale = useLocale();
  const filters = useRunsFilters({});
  const { state } = filters;
  const [query, setQuery] = useState('');
  const settle = useDebouncedCallback(setQuery, CORE_CONFIG.input.searchDebounceMs);
  const options = useAutomationOptions(query.trim());
  const automations = options.data?.items ?? [];
  const more = (options.data?.total ?? 0) - automations.length;
  const picked = useAutomation(state.automation ?? undefined);
  const projectList = useProjects({
    select: (all) => all.filter((project) => !project.isUnassigned),
  });
  const projects = projectList.data ?? [];
  const automationName = state.automation
    ? (picked.data?.name ?? (picked.isError ? t('automations.runs.automationUnread') : undefined))
    : undefined;
  const failed = (text: string, retry: () => unknown) => (
    <span className="flex items-center justify-between gap-2" role="alert">
      {text}
      <Button size="sm" variant="outline" onClick={() => retry()}>
        {t('common.retry')}
      </Button>
    </span>
  );
  const projectName = projects.find((row) => row.id === state.project)?.name;

  return (
    <>
      <SearchChoiceToken
        label={automationName ?? (state.automation ? '…' : t('automations.runs.allAutomations'))}
        value={state.automation ?? ALL}
        dirty={state.automation !== null}
        searchPlaceholder={t('common.search.automations')}
        emptyText={(typed) => t('common.search.noMatch', { query: typed })}
        search={{
          onQueryChange: settle,
          loading: options.isPending,
          loadingText: t('automations.runs.automationsLoading'),
          more: more > 0 ? t('automations.runs.moreAutomations', { count: more }) : undefined,
        }}
        failed={
          options.isError
            ? failed(t('automations.runs.automationsFailed'), options.refetch)
            : undefined
        }
        options={[
          { value: ALL, label: t('automations.runs.allAutomations') },
          ...automations.map((automation) => ({
            value: automation.id,
            label: automation.name,
            description: automationTriggerText(automation, locale, t),
          })),
        ]}
        onValueChange={(value) => filters.setAutomation(value === ALL ? null : value)}
      />
      <SearchChoiceToken
        label={projectName ?? t('automations.runs.allProjects')}
        value={state.project ?? ALL}
        dirty={state.project !== null}
        searchPlaceholder={t('common.search.projects')}
        emptyText={(typed) => t('common.search.noMatch', { query: typed })}
        failed={
          projectList.isError
            ? failed(t('automations.runs.projectsFailed'), projectList.refetch)
            : undefined
        }
        options={[
          { value: ALL, label: t('automations.runs.allProjects') },
          ...projects.map((project) => ({ value: project.id, label: project.name })),
        ]}
        onValueChange={(value) => filters.setProject(value === ALL ? null : value)}
      />
    </>
  );
}
