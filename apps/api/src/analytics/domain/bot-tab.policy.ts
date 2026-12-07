import {
  BOT_ALWAYS_APPROVED_MIN,
  BOT_TURN_ORIGINS,
  type BotAnalyticsRunKind,
  type BotDecisionKind,
  type BotLedgerOrigin,
  type BotTurnFailure,
  type BotTurnOrigin,
  type BotTurnStatus,
} from '@oppenheimer/shared';
import type { AutomationRunStatus, AutomationSkipReason } from '@oppenheimer/shared/automations';
import { costOf } from '@oppenheimer/shared/pricing';

/**
 * The Bots tab, computed on read from the bots' ledger (spend by hour, tool
 * calls, turn times, cards, goals), the automations' runs and the artifacts
 * kept. A figure with nothing under it is null, never zero.
 */

/** An hour's turns of one bot and kind, with the day it starts in, in the reader's zone. */
export interface BotTabUsage {
  botId: string;
  day: string;
  origin: BotLedgerOrigin;
  status: BotTurnStatus;
  failure: BotTurnFailure | null;
  model: string;
  turns: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
}

export interface BotTabTools {
  botId: string;
  calls: number;
  errors: number;
}

export interface BotTabTurnTimes {
  botId: string;
  turns: number;
  medianMs: number;
  p75Ms: number;
}

/** A bot's cards of one tool; the row with no bot is every card of the range. */
export interface BotTabDecisions {
  botId: string | null;
  kind: BotDecisionKind | null;
  tool: string | null;
  asked: number;
  approved: number;
  decided: number;
  medianDecideMs: number | null;
  p75DecideMs: number | null;
}

export interface BotTabGoals {
  ending: string;
  goals: number;
}

export interface BotTabRuns {
  day: string;
  automationId: string;
  automationName: string;
  runTarget: 'bot' | 'session';
  botId: string | null;
  deleted: boolean;
  status: AutomationRunStatus;
  skipReason: AutomationSkipReason | null;
  runs: number;
}

export interface BotTabSources {
  days: readonly string[];
  /** The workspace's bots now, by id, with their names. */
  bots: ReadonlyMap<string, string>;
  usage: readonly BotTabUsage[];
  tools: readonly BotTabTools[];
  turnTimes: readonly BotTabTurnTimes[];
  decisions: readonly BotTabDecisions[];
  goals: readonly BotTabGoals[];
  runs: readonly BotTabRuns[];
  artifacts: number;
}

/** What a skipped run was skipped for: the guard's reason, or `expired` for a firing too old to run. */
export type BotTabSkipReason = AutomationSkipReason | 'expired';

export interface BotTabTotals {
  turns: number;
  completed: number;
  cancelled: number;
  failed: number;
  /** Completed turns over every turn that ended; null when none did. */
  endedWell: number | null;
  tokens: number;
  /** Null when no token in the range has a price. */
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

export interface BotTabWoke {
  origin: BotTurnOrigin;
  turns: number[];
}

export interface BotTabEnding {
  status: 'completed' | 'cancelled' | 'failed';
  failure: BotTurnFailure | null;
  turns: number;
}

export interface BotTabWaiting {
  botId: string;
  botName: string | null;
  kind: BotDecisionKind;
  tool: string;
  asked: number;
  approved: number;
  decided: number;
  medianDecideMs: number | null;
  p75DecideMs: number | null;
  /** Approved every time it was asked, often enough to call it a habit: a candidate for "auto". */
  alwaysApproved: boolean;
}

export interface BotTabSkip {
  reason: BotTabSkipReason;
  runs: number;
}

export interface BotTabAutomation {
  automationId: string;
  name: string;
  target: 'bot' | 'session';
  botId: string | null;
  deleted: boolean;
  dispatched: number;
  skipped: number;
  failed: number;
  skips: BotTabSkip[];
}

export interface BotTabRow {
  botId: string;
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

export interface BotTab {
  bots: number;
  totals: BotTabTotals;
  wokeByDay: BotTabWoke[];
  endings: BotTabEnding[];
  waiting: BotTabWaiting[];
  runsByDay: Record<BotAnalyticsRunKind, number[]>;
  automations: BotTabAutomation[];
  rows: BotTabRow[];
}

/** The share of turns that ended well: completed, against cancelled and failed. */
export function endedWellShare(counts: {
  completed: number;
  cancelled: number;
  failed: number;
}): number | null {
  const ended = counts.completed + counts.cancelled + counts.failed;
  return ended > 0 ? counts.completed / ended : null;
}

/**
 * A permission card the person approved every time, at least
 * `BOT_ALWAYS_APPROVED_MIN` times: asking again costs them a click and the bot
 * a wait. Questions and forms ask for an answer, not a yes, so never are.
 */
export function isAlwaysApproved(card: {
  kind: BotDecisionKind;
  asked: number;
  approved: number;
}): boolean {
  return card.kind === 'approval' && card.asked >= BOT_ALWAYS_APPROVED_MIN
    ? card.approved === card.asked
    : false;
}

/**
 * How a run reads on the Automations chart: failed, skipped before it ran
 * (an expired firing too), or dispatched, whatever it is doing now.
 */
export function runKindOf(status: AutomationRunStatus): BotAnalyticsRunKind {
  if (status === 'failed') return 'failed';
  if (status === 'skipped' || status === 'expired') return 'skipped';
  return 'dispatched';
}

const tokensOf = (row: BotTabUsage) =>
  row.inputTokens + row.outputTokens + row.cacheReadTokens + row.cacheWriteTokens;

interface Spend {
  turns: number;
  completed: number;
  cancelled: number;
  failed: number;
  tokens: number;
  costUsd: number | null;
  unpricedTokens: number;
}

const noSpend = (): Spend => ({
  turns: 0,
  completed: 0,
  cancelled: 0,
  failed: 0,
  tokens: 0,
  costUsd: null,
  unpricedTokens: 0,
});

/** Adds an hour's turns and tokens into a sum; its cost at the model's price, if it has one. */
function addSpend(spend: Spend, row: BotTabUsage, cost: number | null): void {
  spend.turns += row.turns;
  if (row.status === 'completed') spend.completed += row.turns;
  if (row.status === 'cancelled') spend.cancelled += row.turns;
  if (row.status === 'failed') spend.failed += row.turns;
  const tokens = tokensOf(row);
  spend.tokens += tokens;
  if (cost === null) spend.unpricedTokens += tokens;
  else spend.costUsd = (spend.costUsd ?? 0) + cost;
}

/**
 * The tab from its sources. Days are `days`, in order; a row on a day outside
 * them counts in the totals and in no day. A bot the workspace no longer has
 * keeps its row, with no name.
 */
export function botTab(sources: BotTabSources): BotTab {
  const dayIndex = new Map(sources.days.map((day, i) => [day, i]));
  const zeros = () => sources.days.map(() => 0);

  const whole = noSpend();
  const perBot = new Map<string, Spend>();
  const unpricedModels = new Set<string>();
  const woke = new Map<BotTurnOrigin, number[]>();
  const endings = new Map<string, BotTabEnding>();
  for (const row of sources.usage) {
    const cost = costOf({ model: row.model, tokens: row });
    if (cost === null && tokensOf(row) > 0) unpricedModels.add(row.model);
    addSpend(whole, row, cost);
    const bot = perBot.get(row.botId) ?? noSpend();
    addSpend(bot, row, cost);
    perBot.set(row.botId, bot);
    if (row.turns === 0 || row.origin === 'background') continue;

    const i = dayIndex.get(row.day);
    if (i !== undefined) {
      const series = woke.get(row.origin) ?? zeros();
      series[i] = (series[i] ?? 0) + row.turns;
      woke.set(row.origin, series);
    }
    if (row.status === 'completed' || row.status === 'cancelled' || row.status === 'failed') {
      const failure = row.status === 'failed' ? (row.failure ?? 'other') : null;
      const key = `${row.status}:${failure ?? ''}`;
      const ending = endings.get(key) ?? { status: row.status, failure, turns: 0 };
      ending.turns += row.turns;
      endings.set(key, ending);
    }
  }

  const toolsOf = new Map<string, number>();
  let toolCalls = 0;
  let toolErrors = 0;
  for (const row of sources.tools) {
    toolCalls += row.calls;
    toolErrors += row.errors;
    toolsOf.set(row.botId, (toolsOf.get(row.botId) ?? 0) + row.calls);
  }

  const all = sources.decisions.find((row) => row.botId === null);
  const cards = sources.decisions.flatMap((row) =>
    row.botId !== null && row.kind !== null && row.tool !== null
      ? [{ ...row, botId: row.botId, kind: row.kind, tool: row.tool }]
      : [],
  );
  const askedOf = new Map<string, number>();
  for (const card of cards) askedOf.set(card.botId, (askedOf.get(card.botId) ?? 0) + card.asked);
  const approvals = cards.filter((card) => card.kind === 'approval');

  const runsByDay = { dispatched: zeros(), skipped: zeros(), failed: zeros() };
  const automations = new Map<string, BotTabAutomation & { skipsBy: Map<string, number> }>();
  for (const row of sources.runs) {
    const kind = runKindOf(row.status);
    const i = dayIndex.get(row.day);
    if (i !== undefined) runsByDay[kind][i] = (runsByDay[kind][i] ?? 0) + row.runs;
    const automation = automations.get(row.automationId) ?? {
      automationId: row.automationId,
      name: row.automationName,
      target: row.runTarget,
      botId: row.botId,
      deleted: row.deleted,
      dispatched: 0,
      skipped: 0,
      failed: 0,
      skips: [],
      skipsBy: new Map<string, number>(),
    };
    automation[kind] += row.runs;
    const reason = row.status === 'expired' ? 'expired' : row.skipReason;
    if (kind === 'skipped' && reason) {
      automation.skipsBy.set(reason, (automation.skipsBy.get(reason) ?? 0) + row.runs);
    }
    automations.set(row.automationId, automation);
  }
  const runsOf = (automation: BotTabAutomation) =>
    automation.dispatched + automation.skipped + automation.failed;
  const automationRows = [...automations.values()]
    .map(({ skipsBy, ...automation }) => ({
      ...automation,
      skips: [...skipsBy]
        .map(([reason, runs]) => ({ reason: reason as BotTabSkipReason, runs }))
        .sort((a, b) => b.runs - a.runs || a.reason.localeCompare(b.reason)),
    }))
    .sort((a, b) => runsOf(b) - runsOf(a) || a.name.localeCompare(b.name));

  const timesOf = new Map(sources.turnTimes.map((row) => [row.botId, row]));
  const rows: BotTabRow[] = [...perBot].map(([botId, spend]) => {
    const times = timesOf.get(botId);
    return {
      botId,
      name: sources.bots.get(botId) ?? null,
      turns: spend.turns,
      completed: spend.completed,
      endedWell: endedWellShare(spend),
      tokens: spend.tokens,
      costUsd: spend.costUsd,
      unpricedTokens: spend.unpricedTokens,
      toolCalls: toolsOf.get(botId) ?? 0,
      asked: askedOf.get(botId) ?? 0,
      turnMedianMs: times && times.turns > 0 ? times.medianMs : null,
      turnP75Ms: times && times.turns > 0 ? times.p75Ms : null,
    };
  });
  rows.sort((a, b) => b.turns - a.turns || b.tokens - a.tokens || a.botId.localeCompare(b.botId));

  const runs = automationRows.reduce(
    (sum, row) => ({
      all: sum.all + runsOf(row),
      skipped: sum.skipped + row.skipped,
      failed: sum.failed + row.failed,
    }),
    { all: 0, skipped: 0, failed: 0 },
  );

  return {
    bots: sources.bots.size,
    totals: {
      turns: whole.turns,
      completed: whole.completed,
      cancelled: whole.cancelled,
      failed: whole.failed,
      endedWell: endedWellShare(whole),
      tokens: whole.tokens,
      costUsd: whole.costUsd,
      unpricedTokens: whole.unpricedTokens,
      unpricedModels: [...unpricedModels].sort(),
      toolCalls,
      toolErrors,
      approvalsAsked: approvals.reduce((sum, card) => sum + card.asked, 0),
      approvalsApproved: approvals.reduce((sum, card) => sum + card.approved, 0),
      questionsAsked: cards
        .filter((card) => card.kind !== 'approval')
        .reduce((sum, card) => sum + card.asked, 0),
      decided: all?.decided ?? 0,
      decideMedianMs: all?.decided ? all.medianDecideMs : null,
      decideP75Ms: all?.decided ? all.p75DecideMs : null,
      goalsEnded: sources.goals.reduce((sum, row) => sum + row.goals, 0),
      goalsMet: sources.goals
        .filter((row) => row.ending === 'met')
        .reduce((sum, row) => sum + row.goals, 0),
      automationRuns: runs.all,
      automationRunsSkipped: runs.skipped,
      automationRunsFailed: runs.failed,
      artifactsKept: sources.artifacts,
    },
    wokeByDay: BOT_TURN_ORIGINS.flatMap((origin) => {
      const turns = woke.get(origin);
      return turns ? [{ origin, turns }] : [];
    }),
    endings: [...endings.values()].sort(
      (a, b) => ENDING_ORDER[a.status] - ENDING_ORDER[b.status] || b.turns - a.turns,
    ),
    waiting: cards
      .map((card) => ({
        botId: card.botId,
        botName: sources.bots.get(card.botId) ?? null,
        kind: card.kind,
        tool: card.tool,
        asked: card.asked,
        approved: card.approved,
        decided: card.decided,
        medianDecideMs: card.decided ? card.medianDecideMs : null,
        p75DecideMs: card.decided ? card.p75DecideMs : null,
        alwaysApproved: isAlwaysApproved(card),
      }))
      .sort((a, b) => b.asked - a.asked || a.tool.localeCompare(b.tool)),
    runsByDay,
    automations: automationRows,
    rows,
  };
}

const ENDING_ORDER: Record<BotTabEnding['status'], number> = {
  completed: 0,
  cancelled: 1,
  failed: 2,
};
