import { useDebouncedCallback } from '@oppenheimer/design-system-web';
import { useAutomation, useAutomationOptions } from '@oppenheimer/frontend-consumer/react';
import { CORE_CONFIG } from '@oppenheimer/frontend-core/config';
import { useLocale } from '@oppenheimer/frontend-web';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { automationTriggerText } from '../../lib/trigger-text';
import { SearchChoiceToken } from '../search-choice-token';
import { FacetFailure } from './facet-failure';
import { ALL_RUNS } from './lib/all-runs';
import { facetLabel } from './lib/facet-label';

/**
 * The runs list's Automation facet. The API searches the automations: it
 * lists its first matches for what was typed, once typing settles, and says
 * how many more there are to narrow down. The picked one is named from its own
 * read, so a pick past the first matches still reads by name, and one whose
 * read failed says it was not loaded rather than waiting on it for good.
 */
export function RunsAutomationFacet({
  value,
  onChange,
}: {
  value: string | null;
  onChange: (automationId: string | null) => void;
}) {
  const { t } = useTranslation();
  const locale = useLocale();
  const [query, setQuery] = useState('');
  const settle = useDebouncedCallback(setQuery, CORE_CONFIG.input.searchDebounceMs);
  const options = useAutomationOptions(query.trim());
  const automations = options.data?.items ?? [];
  const more = (options.data?.total ?? 0) - automations.length;
  const picked = useAutomation(value ?? undefined);
  const all = t('automations.runs.allAutomations');
  const unread = t('automations.runs.automationUnread');
  // The first read that failed, with the words for it: the options, then the pick.
  const failure = [
    {
      failed: options.isError,
      text: t('automations.runs.automationsFailed'),
      retry: options.refetch,
    },
    { failed: value !== null && picked.isError, text: unread, retry: picked.refetch },
  ].find((read) => read.failed);

  return (
    <SearchChoiceToken
      label={facetLabel(value === null ? null : picked, all, unread)}
      value={value ?? ALL_RUNS}
      dirty={value !== null}
      searchPlaceholder={t('common.search.automations')}
      emptyText={(typed) => t('common.search.noMatch', { query: typed })}
      search={{
        onQueryChange: settle,
        loading: options.isPending,
        loadingText: t('automations.runs.automationsLoading'),
        more: more > 0 ? t('automations.runs.moreAutomations', { count: more }) : undefined,
      }}
      failed={failure ? <FacetFailure text={failure.text} onRetry={failure.retry} /> : undefined}
      options={[
        { value: ALL_RUNS, label: all },
        ...automations.map((automation) => ({
          value: automation.id,
          label: automation.name,
          description: automationTriggerText(automation, locale, t),
        })),
      ]}
      onValueChange={(next) => onChange(next === ALL_RUNS ? null : next)}
    />
  );
}
