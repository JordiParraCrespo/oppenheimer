import type {
  BotDecisionKind,
  BotDecisionOutcome,
  BotGoalEnding,
  BotId,
  BotLedgerOrigin,
  BotProvider,
  BotTurnFailure,
  BotTurnStatus,
  OrganizationId,
} from '@oppenheimer/shared';

/** A workspace's range, cut into days of `timeZone`; one bot's alone when `botId` is set. */
export interface BotLedgerRange {
  organizationId: OrganizationId;
  /** The first day, `YYYY-MM-DD`, in `timeZone`. */
  from: string;
  /** The last day, included, `YYYY-MM-DD`, in `timeZone`. */
  to: string;
  /** IANA zone the days are cut in. The caller validates it. */
  timeZone: string;
  botId?: BotId;
}

/** One bucket of a bot's spend: an hour's turns (or calls outside them) of one kind. */
export interface BotUsageHour {
  botId: BotId;
  /** Epoch milliseconds, on the hour. */
  hourStart: number;
  /** The day that hour starts in, `YYYY-MM-DD`, in the range's zone. */
  day: string;
  origin: BotLedgerOrigin;
  status: BotTurnStatus;
  /** The turns' closed reason; null unless they failed. */
  failure: BotTurnFailure | null;
  provider: BotProvider;
  model: string;
  turns: number;
  messages: number;
  activeMs: number;
  /** Fresh input, as sessions count it: cache reads and writes are apart. */
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
}

/** One bot's calls of one tool over the range. */
export interface BotToolTotal {
  botId: BotId;
  tool: string;
  calls: number;
  errors: number;
}

/** The bots' calls of one tool in one day, every bot summed. */
export interface BotToolDay {
  /** `YYYY-MM-DD`, in the range's zone. */
  day: string;
  tool: string;
  calls: number;
  errors: number;
}

/** How long one bot's turns that ran took over the range. */
export interface BotTurnTimeStats {
  botId: BotId;
  /** The turns that ran (one cancelled while queued did not). */
  turns: number;
  medianMs: number;
  p75Ms: number;
}

/** One bot's cards of one kind, tool and outcome over the range, by when they ended. */
export interface BotDecisionTotal {
  botId: BotId;
  kind: BotDecisionKind;
  tool: string;
  outcome: BotDecisionOutcome;
  count: number;
  /** From asked to decided. */
  medianDecideMs: number;
}

/** How a set of cards went: asked, approved, decided and how long deciding took. */
export interface BotDecisionFigures {
  asked: number;
  /** Approved, including a call approved that then failed. */
  approved: number;
  /** Answered by a person: neither expired nor cleared with the chat. */
  decided: number;
  /** From asked to decided, over the decided ones; null when none was. */
  medianDecideMs: number | null;
  p75DecideMs: number | null;
}

/** How a bot's cards of one tool went over the range. */
export interface BotToolDecisions extends BotDecisionFigures {
  botId: BotId;
  kind: BotDecisionKind;
  tool: string;
}

/**
 * The range's cards, by when they ended: `range` is every card at once, so
 * its median is the range's own and not a median of the tools' medians.
 */
export interface BotDecisionTimes {
  range: BotDecisionFigures;
  byTool: BotToolDecisions[];
}

/** One bot's goals that ended one way over the range. */
export interface BotGoalEndTotal {
  botId: BotId;
  ending: BotGoalEnding;
  goals: number;
  continuations: number;
  tokensUsed: number;
}

/**
 * The bots' ledger, read over a range for Analytics: what the bots did and
 * spent, kept past a cleared chat. A read port: it aggregates and hands out
 * no aggregate.
 */
export interface BotLedgerReader {
  usageByHour(range: BotLedgerRange): Promise<BotUsageHour[]>;
  toolTotals(range: BotLedgerRange): Promise<BotToolTotal[]>;
  toolsByDay(range: BotLedgerRange): Promise<BotToolDay[]>;
  turnTimes(range: BotLedgerRange): Promise<BotTurnTimeStats[]>;
  decisions(range: BotLedgerRange): Promise<BotDecisionTotal[]>;
  /** Each bot's cards by tool, and every card of the range together. */
  decisionTimes(range: BotLedgerRange): Promise<BotDecisionTimes>;
  goalEnds(range: BotLedgerRange): Promise<BotGoalEndTotal[]>;
}
