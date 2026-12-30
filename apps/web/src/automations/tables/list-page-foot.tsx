import { RunsListFoot } from '@oppenheimer/design-system-web';
import { useTranslation } from 'react-i18next';

/**
 * Where an Automations or Bot routines page sits ("26–50 of 140") and the
 * buttons to the pages either side, like the Runs tab's. Drawn whenever there
 * is a page to go back to or on to, also on a page a delete emptied, so the
 * way back is always there.
 */
export function ListPageFoot({
  page,
  onPage,
}: {
  page: { items: unknown[]; total: number; page: number; limit: number };
  onPage: (page: number) => void;
}) {
  const { t } = useTranslation();
  const first = (page.page - 1) * page.limit;
  const last = first + page.items.length;
  if (page.page === 1 && last >= page.total) return null;
  return (
    <RunsListFoot
      range={t('automations.runs.range', {
        from: page.items.length ? first + 1 : 0,
        to: last,
        total: page.total,
      })}
      previousLabel={t('automations.runs.previous')}
      nextLabel={t('automations.runs.next')}
      onPrevious={page.page > 1 ? () => onPage(page.page - 1) : undefined}
      onNext={last < page.total ? () => onPage(page.page + 1) : undefined}
    />
  );
}
