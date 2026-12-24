import { BarList } from '@oppenheimer/design-system-web';
import type { WorkMilestone, WorkMilestonePage } from '@oppenheimer/frontend-consumer';
import { formatCalendarDay, ListPager, listPageOf } from '@oppenheimer/frontend-web';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { shareOf } from '../lib/work-analytics';

/**
 * One page of the open milestones, late ones first, each done against total
 * with the day it finishes at the last four weeks' pace against its target,
 * and the pager over all of them ("1–10 of 23"). None open says so.
 */
export function WorkMilestoneList({
  page,
  locale,
  milestoneLink,
  onPage,
}: {
  page: WorkMilestonePage;
  locale: string;
  /** Plan filtered to the milestone, around its label. */
  milestoneLink: (milestone: WorkMilestone, label: ReactNode) => ReactNode;
  onPage: (next: number) => void;
}) {
  const { t } = useTranslation();
  const day = (iso: string) => formatCalendarDay(iso, locale);
  if (!page.rows.length) {
    return <p className="m-0 text-sm text-fg-muted">{t('analytics.work.milestones.none')}</p>;
  }
  const outlook = (milestone: WorkMilestone) => {
    const target = milestone.targetDate
      ? t('analytics.work.milestones.target', { date: day(milestone.targetDate) })
      : t('analytics.work.milestones.noTarget');
    const projected = milestone.projectedDate
      ? t('analytics.work.milestones.projected', { date: day(milestone.projectedDate) })
      : t('analytics.work.milestones.noPace');
    const late = milestone.late ? `${t('analytics.work.milestones.late')} · ` : '';
    return `${late}${projected} · ${target}`;
  };
  return (
    <>
      <BarList
        rows={page.rows.map((milestone) => ({
          key: milestone.milestoneId,
          label: milestoneLink(milestone, milestone.name),
          value: t('analytics.work.milestones.progress', {
            done: milestone.done,
            total: milestone.total,
          }),
          share: shareOf(milestone.done, milestone.total),
          detail: outlook(milestone),
        }))}
      />
      <ListPager page={listPageOf(page)} onPage={onPage} />
    </>
  );
}
