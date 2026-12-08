import {
  BarList,
  Panel,
  SegmentedControl,
  SegmentedControlItem,
} from '@oppenheimer/design-system-web';
import type { WorkAnalytics, WorkRow } from '@oppenheimer/frontend-consumer';
import { formatShortDuration, formatUsd, formatWorkTime } from '@oppenheimer/frontend-web';
import { Link } from '@tanstack/react-router';
import { type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { type PlanLinks, usePlanLinks } from '../hooks/use-plan-links';
import { shareOf } from '../lib/work-analytics';

const GROUPS = ['projects', 'milestones'] as const;
type Group = (typeof GROUPS)[number];

/**
 * The range by project or by milestone: completed first, then each row's
 * median cycle time, reopened, slipped, your attended time and its sessions'
 * cost at API prices with the cost per completed task. A row opens Plan
 * filtered to it.
 */
export function WorkBreakdown({ data, locale }: { data: WorkAnalytics; locale: string }) {
  const { t } = useTranslation();
  const [group, setGroup] = useState<Group>('projects');
  const links = usePlanLinks();
  const rows = group === 'projects' ? data.projects : data.milestoneRows;
  const completed = rows.reduce((sum, row) => sum + row.completed, 0);

  const detail = (row: WorkRow) =>
    t('analytics.work.table.detail', {
      cycle:
        row.cycleTime.medianHours === null
          ? t('analytics.work.table.noCycle')
          : formatShortDuration(row.cycleTime.medianHours * 3_600_000, t, 'wait'),
      reopened: row.reopened,
      slipped: row.slipped,
      attended: formatWorkTime(row.attendedSeconds, locale),
      cost:
        row.costUsd === null
          ? t('analytics.work.table.noCost')
          : row.costPerCompletedUsd === null
            ? formatUsd(row.costUsd, locale)
            : `${formatUsd(row.costUsd, locale)} (${t('analytics.work.table.perCompleted', {
                cost: formatUsd(row.costPerCompletedUsd, locale),
              })})`,
    });

  return (
    <Panel
      title={t(`analytics.work.table.${group}`)}
      meta={
        <SegmentedControl
          size="sm"
          value={group}
          onValueChange={(next) => setGroup(next as Group)}
          aria-label={t('analytics.work.table.label')}
        >
          {GROUPS.map((value) => (
            <SegmentedControlItem key={value} value={value}>
              {t(`analytics.work.table.${value}`)}
            </SegmentedControlItem>
          ))}
        </SegmentedControl>
      }
    >
      {rows.length ? (
        <BarList
          rows={rows.map((row) => ({
            key: row.id,
            label: labelOf(group, row, links, {
              unnamedProject: t('analytics.work.table.unnamedProject'),
              deletedMilestone: t('analytics.work.table.deletedMilestone'),
            }),
            value: t('analytics.work.table.completed', { count: row.completed }),
            share: shareOf(row.completed, completed),
            detail: detail(row),
          }))}
        />
      ) : (
        <p className="m-0 text-sm text-fg-muted">
          {t(
            group === 'projects'
              ? 'analytics.work.table.noProjects'
              : 'analytics.work.table.noMilestones',
          )}
        </p>
      )}
    </Panel>
  );
}

function labelOf(
  group: Group,
  row: WorkRow,
  links: PlanLinks,
  missing: { unnamedProject: string; deletedMilestone: string },
): ReactNode {
  if (group === 'projects') {
    return (
      <Link to="/plan" search={links.searchOf(row.id)} className="hover:underline">
        {links.nameOf(row.id) ?? missing.unnamedProject}
      </Link>
    );
  }
  if (row.name === null || row.projectId === null) return missing.deletedMilestone;
  return (
    <Link to="/plan" search={links.searchOf(row.projectId, row.id)} className="hover:underline">
      {row.name}
    </Link>
  );
}
