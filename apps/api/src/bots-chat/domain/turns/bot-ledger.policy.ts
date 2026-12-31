import type {
  BotDecisionKind,
  BotDecisionOutcome,
  BotGoalActivity,
  BotGoalEnding,
  BotId,
  BotLedgerOrigin,
  BotProvider,
  BotTokenCounts,
  BotTurnFailure,
  BotTurnStatus,
  OrganizationId,
} from '@oppenheimer/shared';
import { Duration, Time } from '@oppenheimer/shared/time';
import { freshInputTokens } from '@oppenheimer/shared/tokens';

/**
 * The bots' ledger: what a turn, a card or a goal leaves behind when it ends,
 * counts and outcomes only, kept when the chat is cleared. These are the
 * rules every writer of it shares; the tables are `1796627850050-AddBotLedger`'s.
 */

const HOUR_MS = Duration.hours(1).toMilliseconds();

/** The UTC hour a moment falls in: the ledger's buckets are hourly, as the sessions' meters are. */
export function hourStartOf(at: Date): Date {
  return new Date(Math.floor(at.getTime() / HOUR_MS) * HOUR_MS);
}

/**
 * The automation run a turn was queued for: a routine's run keys its turn
 * `automation-run:<automationId>:<runId>` (`routineSourceKey`). Null for any
 * other turn.
 */
export function automationRunIdOf(sourceKey: string | null): string | null {
  const match = sourceKey?.match(AUTOMATION_RUN_KEY);
  return match ? match[1].toLowerCase() : null;
}

const UUID = '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}';
const AUTOMATION_RUN_KEY = new RegExp(`^automation-run:${UUID}:(${UUID})$`);

/** What an ended turn writes to the ledger. */
export interface TurnLedgerEntry {
  organizationId: OrganizationId;
  botId: BotId;
  turnId: string;
  hourStart: Date;
  origin: BotLedgerOrigin;
  status: BotTurnStatus;
  /** The turn's closed reason; empty unless it failed, so it can be part of a bucket's key. */
  failure: BotTurnFailure | '';
  provider: BotProvider;
  model: string;
  automationRunId: string | null;
  /** Null for a turn that ended before it ran (cancelled while queued). */
  startedAt: Date | null;
  endedAt: Date;
  activeMs: number;
  freshInputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
}

/** The ended turn as the ledger reads it. */
export interface LedgerTurn extends BotTokenCounts {
  id: string;
  organizationId: OrganizationId;
  botId: BotId;
  origin: BotLedgerOrigin;
  status: BotTurnStatus;
  failure: BotTurnFailure | null;
  provider: BotProvider;
  model: string;
  sourceKey: string | null;
  startedAt: Date | null;
  endedAt: Date | null;
}

/**
 * A turn's ledger entry, counted in the hour it ended. A turn's end always
 * carries its time; `now` stands in only if one ever does not.
 */
export function turnLedgerEntry(turn: LedgerTurn, now: Date): TurnLedgerEntry {
  const endedAt = turn.endedAt ?? now;
  return {
    organizationId: turn.organizationId,
    botId: turn.botId,
    turnId: turn.id,
    hourStart: hourStartOf(endedAt),
    origin: turn.origin,
    status: turn.status,
    failure: turn.status === 'failed' ? (turn.failure ?? 'other') : '',
    provider: turn.provider,
    model: turn.model,
    automationRunId: automationRunIdOf(turn.sourceKey),
    startedAt: turn.startedAt,
    endedAt,
    activeMs: turn.startedAt
      ? Math.max(0, Time.fromDate(endedAt).since(Time.fromDate(turn.startedAt)).toMilliseconds())
      : 0,
    freshInputTokens: freshInputTokens(turn),
    outputTokens: turn.outputTokens,
    cacheReadTokens: turn.cacheReadTokens,
    cacheWriteTokens: turn.cacheWriteTokens,
  };
}

/** A card in one of these has no outcome yet, so the ledger holds no decision for it. */
export const UNDECIDED_CARD_STATUSES = ['pending'] as const;

/** The outcomes nobody chose: such a card was asked but never decided, so it has no time to decide. */
export const UNCHOSEN_DECISION_OUTCOMES: readonly BotDecisionOutcome[] = ['expired', 'cleared'];

/** The outcomes of a call its owner approved: one that then failed was approved all the same. */
export const APPROVED_DECISION_OUTCOMES: readonly BotDecisionOutcome[] = ['approved', 'failed'];

/**
 * The tool each kind of card stands for: an approval names the call that
 * asked; a card of questions and a form are their own tools.
 */
export const DECISION_CARD_TOOLS: Readonly<Record<Exclude<BotDecisionKind, 'approval'>, string>> = {
  question: 'ask_user',
  form: 'ask_form',
};

/**
 * How a goal's end is kept: as its line says it, or `met` when the call that
 * ended it is the record (`end_goal` from another turn, which writes no line).
 */
export function goalEndingOf(
  activity: Extract<BotGoalActivity, 'met' | 'cleared' | 'exhausted' | 'stopped'> | null,
): BotGoalEnding {
  return activity ?? 'met';
}
