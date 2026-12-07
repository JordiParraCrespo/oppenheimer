import { z } from 'zod';
import { timeZoneSchema } from './automation.schema.js';
import { planStatsDays } from './plan-stats.schema.js';
import { calendarDateSchema } from './task.schema.js';

/**
 * `GET /analytics/bots`: Analytics' Bots tab. What the bots did on their own
 * over the reader's calendar days, read from the bots' ledger, which a
 * cleared chat leaves whole, with the automations' runs and the artifacts kept.
 */

/** The longest range one read covers: the tab's longest preset. */
export const BOT_ANALYTICS_MAX_DAYS = 90;

/**
 * How often a tool must have been asked about, and approved every time, before
 * the tab names it a candidate for "auto": one yes is not a habit.
 */
export const BOT_ALWAYS_APPROVED_MIN = 3;

/** How an automation's run ended up, as the Automations chart splits a day. */
export const BOT_ANALYTICS_RUN_KINDS = ['dispatched', 'skipped', 'failed'] as const;
export type BotAnalyticsRunKind = (typeof BOT_ANALYTICS_RUN_KINDS)[number];

export const botAnalyticsQuerySchema = z
  .object({
    from: calendarDateSchema,
    /** Included. */
    to: calendarDateSchema,
    timeZone: timeZoneSchema,
  })
  .refine((query) => query.from <= query.to, { path: ['to'] })
  .refine((query) => planStatsDays(query.from, query.to) <= BOT_ANALYTICS_MAX_DAYS, {
    path: ['from'],
  });

export type BotAnalyticsQueryDto = z.infer<typeof botAnalyticsQuerySchema>;
