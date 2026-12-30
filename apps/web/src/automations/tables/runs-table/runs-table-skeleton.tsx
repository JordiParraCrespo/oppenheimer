import {
  InlineToken,
  RunRowSkeleton,
  RunsList,
  RunsListFoot,
  RunsListHead,
  Skeleton,
} from '@oppenheimer/design-system-web';
import { LoadingStatus } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { FilterRow } from '../filter-row';
import { RUN_STATUS_TABS, type RunStatusTab } from './lib/runs-search';

/** As many rows as a page of runs usually shows: enough to stand for it, not a full page to collapse. */
const ROWS = 5;

/**
 * The runs list's place while its first page has not answered, in the
 * list's own card: the status tabs written with their counts as bars, the
 * facets (`facets`, the Runs tab's) at their size, the period as the URL
 * says it, the real column heads, rows on the row's grid and the pager, so
 * the list that replaces it grows by its rows and nothing else moves.
 */
export function RunsSkeleton({
  status,
  period,
  dirty,
  facets = false,
}: {
  status: RunStatusTab;
  /** The period as the URL names it: a named period's label, or the picked days. */
  period: string;
  dirty: boolean;
  facets?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <RunsList aria-busy>
      <LoadingStatus />
      <FilterRow
        tabs={RUN_STATUS_TABS}
        value={status}
        label={(tab) => t(`automations.runs.${tab}`)}
        count={() => <Skeleton shape="sm" className="h-2 w-3" />}
        disabled
      >
        {facets ? (
          <>
            <Skeleton shape="pill" className="h-7 w-32" />
            <Skeleton shape="pill" className="h-7 w-28" />
          </>
        ) : null}
        <InlineToken size="sm" dirty={dirty} disabled>
          {period}
        </InlineToken>
      </FilterRow>
      <RunsListHead
        aria-hidden
        columns={[
          t('automations.runs.run'),
          t('automations.runs.automation'),
          t('automations.runs.time'),
        ]}
      />
      {Array.from({ length: ROWS }, (_, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: placeholders have no identity but their place.
        <RunRowSkeleton key={index} index={index} />
      ))}
      <RunsListFoot
        aria-hidden
        range={<Skeleton shape="sm" className="h-2.5 w-20" />}
        previousLabel={t('automations.runs.previous')}
        nextLabel={t('automations.runs.next')}
      />
    </RunsList>
  );
}
