import type { AutomationSkipReason } from '@oppenheimer/shared/automations';
import type {
  BotDecisionKind,
  BotTurnFailure,
  BotTurnOrigin,
} from '@oppenheimer/shared/schemas/bot';
import type { BotAnalyticsRunKind } from '@oppenheimer/shared/schemas/bot-analytics';

/** What a Bots tab read asks for: days in the reader's calendar and their zone. Bots have no project. */
export interface BotAnalyticsQuery {
  from: string;
  to: string;
  timeZone: string;
}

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
  endedWell: number | null;
  tokens: number;
  costUsd: number | null;
  unpricedTokens: number;
  unpricedModels: string[];
  toolCalls: number;
  toolErrors: number;
  approvalsAsked: number;
  approvalsApproved: number;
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
  alwaysApproved: boolean;
}

export type BotAnalyticsSkipReason = AutomationSkipReason | 'expired';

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
 * What the bots did over a range, by day (in the order of `days`) in the
 * reader's zone, from their ledger, which a cleared chat leaves whole: why
 * they woke, how turns ended, what they asked you, every automation's runs,
 * and each bot. `bots` is how many the workspace has now.
 */
export interface BotAnalytics {
  from: string;
  to: string;
  timeZone: string;
  days: string[];
  bots: number;
  totals: BotAnalyticsTotals;
  wokeByDay: { origin: BotTurnOrigin; turns: number[] }[];
  endings: BotAnalyticsEnding[];
  waiting: BotAnalyticsWaiting[];
  runsByDay: Record<BotAnalyticsRunKind, number[]>;
  automations: BotAnalyticsAutomation[];
  rows: BotAnalyticsRow[];
}
