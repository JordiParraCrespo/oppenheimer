import type { AgentId } from '@oppenheimer/design-system-web';
import { addDays, weekdayOf } from '@oppenheimer/frontend-web';

/** How many week columns the activity grid draws, this week included. */
const ACTIVITY_WEEKS = 52;

/**
 * The days the activity grid reads: from the Monday 51 weeks before this
 * week's, to today. At most 364 days, under the read's limit of a year.
 */
export function activityRangeOf(today: string): { from: string; to: string } {
  return { from: addDays(today, -weekdayOf(today) - (ACTIVITY_WEEKS - 1) * 7), to: today };
}

/** A day of the year read: whether anything happened, and how much the agents did. */
export interface ActivitySlot {
  date: string;
  tokens: number;
  attendedSeconds: number;
}

/**
 * The year's days as week columns, Monday first: `days` starts on a Monday
 * (as `activityRangeOf` reads it), and the slots after today are `null`.
 */
export function activityWeeks(days: readonly ActivitySlot[]): (ActivitySlot | null)[][] {
  const weeks: (ActivitySlot | null)[][] = [];
  for (let start = 0; start < days.length; start += 7) {
    weeks.push(Array.from({ length: 7 }, (_, row) => days[start + row] ?? null));
  }
  return weeks;
}

/** A day counts towards a streak when an agent worked or you attended a session. */
export const isActive = (day: ActivitySlot) => day.tokens > 0 || day.attendedSeconds > 0;

/**
 * The longest run of active days, and the run that is still going: it ends
 * today, or yesterday while today has nothing yet, so a streak does not read
 * 0 every morning.
 */
export function streaksOf(days: readonly ActivitySlot[]): { longest: number; current: number } {
  let longest = 0;
  let run = 0;
  for (const day of days) {
    run = isActive(day) ? run + 1 : 0;
    longest = Math.max(longest, run);
  }
  const last = days.length - 1;
  let current = 0;
  for (let i = days[last] && !isActive(days[last]) ? last - 1 : last; i >= 0; i -= 1) {
    const day = days[i];
    if (!day || !isActive(day)) break;
    current += 1;
  }
  return { longest, current };
}

/**
 * The column each month's name sits over: the first week that holds the 1st
 * of a month. A name too close to the one before it (the first column's month
 * when its 1st is a week later) is dropped, so two never overlap.
 */
export function monthColumns(weeks: readonly (readonly (ActivitySlot | null)[])[]): {
  column: number;
  date: string;
}[] {
  const columns: { column: number; date: string }[] = [];
  weeks.forEach((week, column) => {
    const first = week.find((day) => day?.date.endsWith('-01'));
    if (first) columns.push({ column, date: first.date });
  });
  return columns.filter((month, i) => {
    const next = columns[i + 1];
    return !next || next.column - month.column >= 3;
  });
}

/** The busiest hour of the day, 0 to 23; `null` when no hour has any. */
export function busiestHour(values: readonly number[]): number | null {
  const peak = Math.max(0, ...values);
  return peak > 0 ? values.indexOf(peak) : null;
}

/**
 * The agent mark a model is drawn with: Anthropic's models with Claude Code's,
 * OpenAI's with Codex's, and the others with their own agent's when it has
 * one. `null` for a model no mark stands for.
 */
export function modelMarkOf(model: string): AgentId | null {
  const id = model.toLowerCase();
  if (id.startsWith('claude')) return 'claude-code';
  if (id.startsWith('gpt') || id.includes('codex') || /^o\d/.test(id)) return 'codex';
  if (id.startsWith('grok')) return 'grok';
  if (id.startsWith('qwen')) return 'qwen';
  if (id.startsWith('glm')) return 'glm';
  if (id.startsWith('deepseek')) return 'deepseek';
  return null;
}
