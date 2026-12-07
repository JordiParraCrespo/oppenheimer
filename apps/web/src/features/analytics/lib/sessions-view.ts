import type { SessionAnalytics } from '@oppenheimer/frontend-consumer';
import { formatWorkTime } from '@oppenheimer/frontend-web';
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

/** A day's answer times as the chart plots them, minutes; a day with no answer has none to plot. */
export function waitingMinutes(data: SessionAnalytics): { median: number[]; p75: number[] } {
  return {
    median: data.waitingByDay.map((day) => (day.medianSeconds ?? 0) / 60),
    p75: data.waitingByDay.map((day) => (day.p75Seconds ?? 0) / 60),
  };
}
