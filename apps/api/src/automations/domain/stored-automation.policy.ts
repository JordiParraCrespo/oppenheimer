import {
  AUTOMATION_PLACES,
  type AutomationPlace,
  SCHEDULE_FREQUENCIES,
  type ScheduleFrequency,
} from '@oppenheimer/shared/automations';
import { oneOf } from '@oppenheimer/shared/json';
import type { ScheduleTriggerConfig } from './automation.types';

/**
 * What a stored automation reads as where its row names no value, or a frequency
 * or a place this build does not know: a default, so such a row never fails a
 * list. An hour, a minute or a weekday that is no number is not mended: it reads
 * as NaN.
 */

/** Every day at nine, the editor's own first proposal. */
const FALLBACK_SCHEDULE = { frequency: 'daily', hour: 9, minute: 0 } as const;

/** A schedule trigger's rule, from its stored config. */
export function storedScheduleOf(config: Record<string, unknown>): ScheduleTriggerConfig {
  return {
    frequency:
      oneOf<ScheduleFrequency>(SCHEDULE_FREQUENCIES, config.frequency) ??
      FALLBACK_SCHEDULE.frequency,
    hour: Number(config.hour ?? FALLBACK_SCHEDULE.hour),
    minute: Number(config.minute ?? FALLBACK_SCHEDULE.minute),
    ...(Array.isArray(config.days) ? { days: config.days.map(Number) } : {}),
    ...(typeof config.dayOfMonth === 'number' ? { dayOfMonth: config.dayOfMonth } : {}),
    ...(typeof config.date === 'string' ? { date: config.date } : {}),
    ...(typeof config.expression === 'string' ? { expression: config.expression } : {}),
  };
}

/** The zone a stored schedule is read in: UTC for one saved with none. */
export function storedTimeZoneOf(timezone: string | null): string {
  return timezone ?? 'UTC';
}

/** Where a stored session automation starts its sessions: a host, which every build knows. */
export function storedPlaceOf(place: string): AutomationPlace {
  return oneOf<AutomationPlace>(AUTOMATION_PLACES, place) ?? 'host';
}
