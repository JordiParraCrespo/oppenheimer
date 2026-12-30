import type { KpiFamily } from '@oppenheimer/design-system-web';
import {
  Ban,
  Bot,
  CalendarCheck,
  CircleCheck,
  CircleDollarSign,
  CirclePlus,
  type LucideIcon,
  RotateCcw,
  Timer,
} from '@oppenheimer/design-system-web/icons';
import type { ParseKeys } from 'i18next';

/**
 * A Work tile's look, held once for the tile and its placeholder: its label,
 * the family its accent names, its icon, and whether the read carries its
 * values by day. Cycle time is a median over the range, reopened and on time
 * have no day in the read, blocked is a count of now and the cost per task
 * has no daily spend here, so those draw no sparkline.
 */
export interface WorkFigure {
  label: ParseKeys;
  family: KpiFamily;
  icon: LucideIcon;
  sparkline: boolean;
}

/** The tiles, in the order the tab draws them. */
export const WORK_FIGURES = {
  completed: {
    label: 'analytics.work.tiles.completed',
    family: 'outcome',
    icon: CircleCheck,
    sparkline: true,
  },
  created: {
    label: 'analytics.work.tiles.created',
    family: 'activity',
    icon: CirclePlus,
    sparkline: true,
  },
  cycleTime: {
    label: 'analytics.work.tiles.cycleTime',
    family: 'time',
    icon: Timer,
    sparkline: false,
  },
  reopened: {
    label: 'analytics.work.tiles.reopened',
    family: 'outcome',
    icon: RotateCcw,
    sparkline: false,
  },
  blockedNow: {
    label: 'analytics.work.tiles.blockedNow',
    family: 'outcome',
    icon: Ban,
    sparkline: false,
  },
  onTime: {
    label: 'analytics.work.tiles.onTime',
    family: 'outcome',
    icon: CalendarCheck,
    sparkline: false,
  },
  doneByAgents: {
    label: 'analytics.work.tiles.doneByAgents',
    family: 'outcome',
    icon: Bot,
    sparkline: true,
  },
  costPerCompleted: {
    label: 'analytics.work.tiles.costPerCompleted',
    family: 'spend',
    icon: CircleDollarSign,
    sparkline: false,
  },
} as const satisfies Record<string, WorkFigure>;
