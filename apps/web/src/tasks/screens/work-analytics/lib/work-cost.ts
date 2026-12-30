import type { WorkRow } from '@oppenheimer/frontend-consumer';
import { formatUsd } from '@oppenheimer/frontend-web';
import type { TFunction } from 'i18next';

/** What a row's sessions cost, with the cost per completed task beside it where there is one. */
export function workCost(
  row: Pick<WorkRow, 'costUsd' | 'costPerCompletedUsd'>,
  locale: string,
  t: TFunction,
): string {
  if (row.costUsd === null) return t('analytics.work.table.noCost');
  const cost = formatUsd(row.costUsd, locale);
  if (row.costPerCompletedUsd === null) return cost;
  const each = t('analytics.work.table.perCompleted', {
    cost: formatUsd(row.costPerCompletedUsd, locale),
  });
  return `${cost} (${each})`;
}
