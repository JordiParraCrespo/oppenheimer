import { z } from 'zod';
import type { AutomationSkipReason } from '../automations/catalog.js';
import { timeZoneSchema } from './automation.schema.js';
import type { BotDecisionKind, BotTurnFailure, BotTurnOrigin } from './bot.schema.js';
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

/** What a skipped run was skipped for: the guard's reason, or `expired` for a firing too old to run. */
export type BotAnalyticsSkipReason = AutomationSkipReason | 'expired';

/**
 * The range's headline. A share, a cost or a time is `null` when nothing in
 * the range measured it (no turn ended, no token priced, no card decided):
 * not measured, never zero.
 */
export interface BotAnalyticsTotals {
  turns: number;
  completed: number;
  cancelled: number;
  failed: number;
  /** Completed turns over every turn that ended, 0 to 1. */
  endedWell: number | null;
  tokens: number;
  costUsd: number | null;
  unpricedTokens: number;
  unpricedModels: string[];
  toolCalls: number;
  toolErrors: number;
  approvalsAsked: number;
  approvalsApproved: number;
  /** Cards of questions and forms. */
  questionsAsked: number;
  decided: number;
  decideMedianMs: number | null;
  decideP75Ms: number | null;
  goalsEnded: number;
  goalsMet: number;
  automationRuns: number;
  automationRunsSkipped: number;
  automationRunsFailed: number;
  artifactsKept: number;
}

export interface BotAnalyticsEnding {
  status: 'completed' | 'cancelled' | 'failed';
  failure: BotTurnFailure | null;
  turns: number;
}

/** One bot's cards of one tool. */
export interface BotAnalyticsWaiting {
  botId: string;
  botName: string | null;
  kind: BotDecisionKind;
  tool: string;
  asked: number;
  approved: number;
  decided: number;
  medianDecideMs: number | null;
  p75DecideMs: number | null;
  /**
   * Approved every time it was asked, often enough to call it a habit, and of
   * a tool the person can allow (never one decided call by call): a candidate for "auto".
   */
  alwaysApproved: boolean;
}

export interface BotAnalyticsAutomation {
  automationId: string;
  name: string;
  target: 'bot' | 'session';
  botId: string | null;
  deleted: boolean;
  dispatched: number;
  skipped: number;
  failed: number;
  skips: { reason: BotAnalyticsSkipReason; runs: number }[];
}

export interface BotAnalyticsRow {
  botId: string;
  /** `null` for a bot the workspace no longer has. */
  name: string | null;
  turns: number;
  completed: number;
  endedWell: number | null;
  tokens: number;
  costUsd: number | null;
  unpricedTokens: number;
  toolCalls: number;
  asked: number;
  turnMedianMs: number | null;
  turnP75Ms: number | null;
}

/**
 * What the bots did over a range, by day (in the order of the range's days)
 * in the reader's zone: why they woke, how turns ended, what they asked you,
 * every automation's runs, and each bot. `bots` is how many the workspace has now.
 */
export interface BotAnalyticsReport {
  bots: number;
  totals: BotAnalyticsTotals;
  wokeByDay: { origin: BotTurnOrigin; turns: number[] }[];
  endings: BotAnalyticsEnding[];
  waiting: BotAnalyticsWaiting[];
  runsByDay: Record<BotAnalyticsRunKind, number[]>;
  automations: BotAnalyticsAutomation[];
  rows: BotAnalyticsRow[];
}
