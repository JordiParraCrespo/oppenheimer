import { record } from './transcript-values';

/** One of the plan's usage windows: the share used, 0–100, and when it resets. */
export interface ChatLimit {
  usedPercent: number;
  resetsAt: Date | null;
}

/**
 * The figures Claude Code hands its status line, which the runner sends
 * beside the transcript (`oppenheimer.status` entries): how full the context
 * is, by the CLI's own count, and the plan's 5-hour and weekly windows. Each
 * part is absent until the CLI sends it, and the windows never come for an
 * account on an API key.
 */
export interface ChatStatus {
  context: { usedPercent: number; window: number } | null;
  fiveHour: ChatLimit | null;
  sevenDay: ChatLimit | null;
}

/** The entry the runner adds for the status line's figures. */
export const STATUS_ENTRY = 'oppenheimer.status';

/** A share the CLI sent, as a number from 0 to 100, or none. */
function percentOf(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.min(100, Math.max(0, value))
    : null;
}

function limitOf(value: unknown): ChatLimit | null {
  const window = record(value);
  const usedPercent = percentOf(window?.used_percentage);
  if (usedPercent === null) return null;
  const resets = window?.resets_at;
  return {
    usedPercent,
    resetsAt: typeof resets === 'number' && resets > 0 ? new Date(resets * 1000) : null,
  };
}

/** The status entry the runner sends, read loosely like every other. */
export function statusOf(value: unknown): ChatStatus {
  const entry = record(value);
  const context = record(entry?.context_window);
  const limits = record(entry?.rate_limits);
  const usedPercent = percentOf(context?.used_percentage);
  const window = context?.context_window_size;
  return {
    context:
      usedPercent !== null && typeof window === 'number' && window > 0
        ? { usedPercent, window }
        : null,
    fiveHour: limitOf(limits?.five_hour),
    sevenDay: limitOf(limits?.seven_day),
  };
}
