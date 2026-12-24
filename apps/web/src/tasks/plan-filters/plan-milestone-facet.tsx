import {
  Button,
  MilestoneGlyph,
  SearchableFacetSelect,
  Skeleton,
} from '@oppenheimer/design-system-web';
import { useTranslation } from 'react-i18next';
import type { PlanCounts } from './lib/plan-scope';

/** The facet's first option: nothing narrowed. */
const ALL = 'all';

/** A set `pill` facet's frame, for a pick whose name has not answered yet. */
const PENDING_FACET =
  'inline-flex h-(--control-h-sm) shrink-0 items-center gap-1.75 rounded-pill bg-selected-surface px-3 text-selected-fg [&_svg]:size-3.25 [&_svg]:shrink-0';

/**
 * The Milestone facet: every milestone of the picked projects, searched on
 * the API, each with its count. The pick, read by id (`picked`), stays named
 * while the page answered does not hold it, holds its place until its name
 * answers, and says so with Retry when that read fails.
 */
export function PlanMilestoneFacet({
  milestoneId,
  picked,
  picker,
  counts,
  onChange,
}: {
  milestoneId: string | undefined;
  /** The pick's own read, by id. */
  picked: { data: { name: string } | undefined; isError: boolean; refetch: () => unknown };
  /** The search's read (`useMilestonePicker`). */
  picker: {
    items: readonly { id: string; name: string }[];
    search: (text: string) => void;
    more: number;
    loading: boolean;
    failed: Error | null;
    retry: () => void;
  };
  counts: PlanCounts | undefined;
  onChange: (milestoneId: string | undefined) => void;
}) {
  const { t } = useTranslation();
  const milestone = picked.data;
  if (milestoneId && milestone === undefined && !picked.isError) {
    return (
      <span aria-hidden className={PENDING_FACET}>
        <MilestoneGlyph />
        <Skeleton shape="sm" className="h-2.5 w-20" />
      </span>
    );
  }
  // The read to say failed under the options: the search's, else the pick's own.
  const failures = [
    {
      failed: Boolean(picker.failed),
      text: t('common.milestonePicker.failed'),
      retry: picker.retry,
    },
    {
      failed: milestone === undefined && picked.isError,
      text: t('common.milestonePicker.unread'),
      retry: () => void picked.refetch(),
    },
  ];
  const failure = failures.find((read) => read.failed);
  const countOf = (id: string) => (counts ? (counts.byMilestone[id] ?? 0) : undefined);

  return (
    <SearchableFacetSelect
      variant="pill"
      label={t('tasks.filters.milestone')}
      icon={<MilestoneGlyph />}
      searchPlaceholder={t('common.search.milestones')}
      emptyText={(query) => t('common.search.noMatch', { query })}
      value={milestoneId ?? ALL}
      onValueChange={(value) => onChange(value === ALL ? undefined : value)}
      search={{
        onQueryChange: picker.search,
        loading: picker.loading,
        loadingText: t('common.milestonePicker.loading'),
        more:
          picker.more > 0 ? t('common.milestonePicker.more', { count: picker.more }) : undefined,
      }}
      failed={
        failure ? (
          <>
            {failure.text}
            <Button size="sm" variant="outline" onClick={failure.retry}>
              {t('common.retry')}
            </Button>
          </>
        ) : undefined
      }
      options={[
        { value: ALL, label: t('tasks.filters.allMilestones') },
        ...(milestoneId && !picker.items.some((row) => row.id === milestoneId)
          ? [
              {
                value: milestoneId,
                label: milestone?.name ?? t('common.milestonePicker.unread'),
                count: countOf(milestoneId),
              },
            ]
          : []),
        ...picker.items.map((row) => ({
          value: row.id,
          label: row.name,
          count: countOf(row.id),
        })),
      ]}
    />
  );
}
