import type { BarDatum } from '@oppenheimer/design-system-web';
import type { SessionAnalytics } from '@oppenheimer/frontend-consumer';
import {
  addDays,
  calendarAxis,
  formatCalendarDay,
  formatWorkTime,
  weekdayOf,
} from '@oppenheimer/frontend-web';
import { CODING_AGENTS, isCodingAgentId } from '@oppenheimer/shared/agents';
import { CLOUD_AGENT_LABELS } from '@oppenheimer/shared/schemas/cloud-agent';

/**
 * How long a person took to answer: seconds under a minute, since a quick
 * answer is the common case and "0m" would hide it, then hours and minutes.
 */
export function formatWait(seconds: number, locale: string): string {
  if (seconds >= 60) return formatWorkTime(seconds, locale);
  return new Intl.NumberFormat(locale, {
    style: 'unit',
    unit: 'second',
    unitDisplay: 'narrow',
    maximumFractionDigits: 0,
  }).format(Math.max(0, Math.round(seconds)));
}

/** An agent's name as the console writes it; an id this build does not know, as it came. */
export function agentLabelOf(agent: string): string {
  if (isCodingAgentId(agent)) return CODING_AGENTS[agent].label;
  return Object.hasOwn(CLOUD_AGENT_LABELS, agent)
    ? CLOUD_AGENT_LABELS[agent as keyof typeof CLOUD_AGENT_LABELS]
    : agent;
}

/** Whether any session lived in the range at all. */
export function anySessions(data: SessionAnalytics): boolean {
  return data.totals.sessions > 0;
}

/**
 * Waiting on you's bars, a day each at any range: the API gives a day's median
 * and p75, not its answers, and a week's median is not the mean of its days'.
 * Plotted in minutes; a day with no answer has none to plot. The axis reads
 * the day of the month, with the month under the first bar in it, so a
 * month's labels fit; the readout keeps the full date.
 */
export function waitingBars(data: SessionAnalytics, locale: string): BarDatum[] {
  const axis = calendarAxis(data.days, locale);
  return data.days.map((day, i) => ({
    key: day,
    ...axis[i],
    readoutLabel: formatCalendarDay(day, locale),
    values: {
      median: (data.waitingByDay[i]?.medianSeconds ?? 0) / 60,
      p75: (data.waitingByDay[i]?.p75Seconds ?? 0) / 60,
    },
  }));
}

/**
 * Past this many days, Starts draws a bar a week: a month of groups of five
 * is hairlines, and a fortnight is the most that still reads.
 */
const DAILY_BARS_MAX = 14;

export interface StartsBar {
  /** The day, or the Monday of the week. */
  start: string;
  /** Starts by origin, and the failed ones, that day or week. */
  values: Record<keyof SessionAnalytics['startsByDay'], number>;
}

/** Starts' bars: one a day up to a fortnight, one a week past it, the failed ones summed with the rest. */
export function startsBars(data: SessionAnalytics): { weekly: boolean; bars: StartsBar[] } {
  const weekly = data.days.length > DAILY_BARS_MAX;
  const bars = new Map<string, StartsBar>();
  data.days.forEach((day, i) => {
    const start = weekly ? addDays(day, -weekdayOf(day)) : day;
    const bar = bars.get(start) ?? {
      start,
      values: { person: 0, automation: 0, review: 0, bot: 0, failed: 0 },
    };
    for (const key of Object.keys(bar.values) as (keyof StartsBar['values'])[]) {
      bar.values[key] += data.startsByDay[key]?.[i] ?? 0;
    }
    bars.set(start, bar);
  });
  return { weekly, bars: [...bars.values()] };
}
