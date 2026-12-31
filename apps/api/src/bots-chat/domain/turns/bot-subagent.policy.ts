import {
  BOT_SUBAGENT_PROGRESS_TASK_MAX,
  BOT_SUBAGENT_STATUSES,
  type BotSubagentProgress,
  type BotSubagentRun,
  type BotSubagentStatus,
} from '@oppenheimer/shared';
import { Duration } from '@oppenheimer/shared/time';
import { type BotStepCause, causeOf, causeOfRecord } from '../messages/bot-step-cause.policy';
import { promptText } from '../tools/bot-prompt-text.policy';
import { BOT_TOOL_OUTPUT_MAX, cut, fenceUntrusted } from '../tools/bot-tool-text.policy';
import type { EngineEndReason } from './bot-turn.entity';

/**
 * A bot's subagents (`delegate`): children the turn runs
 * in parallel, each on one self-contained task, read-only, and answering
 * back into the same turn, where the bot writes the answer. These are their
 * limits, the prompt a child runs on, and how what they said reaches the
 * bot: as data, fenced, never as instructions.
 */

/** Tasks one `delegate` call may hand out. */
export const SUBAGENT_TASKS_MAX = 4;
/** Children of one call running at once; the rest wait for a free slot. */
export const SUBAGENT_CONCURRENCY = 3;
/** `delegate` calls one turn may make. */
export const SUBAGENT_CALLS_PER_TURN = 2;
/** How long one child may run before it is stopped as `timed_out`. */
export const SUBAGENT_TIME_LIMIT_MS = 90_000;
/** Model round trips one child may take. */
export const SUBAGENT_MAX_STEPS = 8;
/** The longest task a child is given. */
export const SUBAGENT_TASK_MAX = 2_000;
/** The most of one child's answer the bot reads, and the chat keeps. */
export const SUBAGENT_RESULT_MAX = 4_000;

/**
 * The child's whole system prompt: who it works for, that it only reads,
 * that it answers once and to the bot, and that fenced text is data. It
 * gets none of the bot's soul, memory or conversation: its task is the
 * whole of what it knows.
 */
export function composeSubagentPrompt(botName: string): string {
  return promptText('web/job-subagent.system', { botName });
}

/** The child's message: its task, with the context the bot chose to hand it. */
export function composeSubagentTask(task: string, context: string | undefined): string {
  return context?.trim() ? `${task}\n\nContext from the bot:\n${context.trim()}` : task;
}

/**
 * How a child ended, from the engine's end and what stopped it from
 * outside: the turn being stopped is `cancelled`, its own clock running out
 * is `timed_out`, and running out of steps still answered.
 */
export function subagentStatusOf(
  reason: EngineEndReason,
  stopped: 'turn' | 'time_limit' | null,
): BotSubagentStatus {
  if (stopped === 'turn') return 'cancelled';
  if (stopped === 'time_limit') return 'timed_out';
  if (reason === 'completed' || reason === 'max_steps') return 'completed';
  return reason;
}

/**
 * What a child leaves behind. `result` says why it did not finish, then what
 * it had written: what the bot reads, and a client that does not know the
 * code. When why is ours to say it is a code too, with what the child had
 * written apart.
 */
export function subagentEnd(
  status: BotSubagentStatus,
  said: string,
  failure: { error: string | null; started: boolean },
): Pick<BotSubagentRun, 'result' | 'cause' | 'written'> {
  if (status === 'completed') return { result: cut(said, SUBAGENT_RESULT_MAX) };
  const ours = status === 'failed' && failure.error ? null : ownEnd(status, failure.started);
  const why = ours?.words ?? failure.error;
  const result = said ? `${why}\n\nWhat it had written:\n${said}` : (why ?? '');
  return {
    result: cut(result, SUBAGENT_RESULT_MAX),
    ...(ours && { cause: ours.cause, written: cut(said, SUBAGENT_RESULT_MAX) }),
  };
}

/** An end of ours, as the person's code and in the bot's words. */
function ownEnd(
  status: Exclude<BotSubagentStatus, 'completed'>,
  started: boolean,
): { cause: BotStepCause; words: string } {
  if (status === 'timed_out') {
    const words = promptText('web/tools-subagents.stopped-at-limit', {
      subagentTimeLimitSeconds: String(Duration.milliseconds(SUBAGENT_TIME_LIMIT_MS).toSeconds()),
    });
    return { cause: causeOf('timeLimit'), words };
  }
  if (status === 'cancelled') {
    return { cause: causeOf('stoppedWithTurn'), words: 'Stopped with the turn.' };
  }
  return started
    ? {
        cause: causeOf('failedUnsaid'),
        words: promptText('web/tools-subagents.failed-without-saying'),
      }
    : { cause: causeOf('notStarted'), words: 'It could not start.' };
}

/**
 * What of the tool's answer the report keeps for its words around the
 * answers: the heading, each child's status, task and tools lines and fence,
 * and the closing line.
 */
const REPORT_FRAME_MAX = 2_000;

/** How much of a child's task, and of the names of the tools it called, the report shows, in characters. */
const REPORT_LINE_MAX = 200;

/**
 * What the bot reads back from a `delegate` call: one block per child, its
 * status and tools on a line, its answer fenced as data, and a closing line
 * saying the bot answers, not the children. The answers share what a tool
 * may hand the model, so every child's block reaches it, each answer cut to
 * its share rather than the last child's dropped.
 */
export function subagentReport(runs: readonly BotSubagentRun[]): string {
  const share = Math.floor((BOT_TOOL_OUTPUT_MAX - REPORT_FRAME_MAX) / Math.max(1, runs.length));
  const failed = runs.filter((run) => run.status !== 'completed').length;
  const blocks = runs.map((run, index) => {
    const tools = run.toolCalls.length ? cut(run.toolCalls.join(', '), REPORT_LINE_MAX) : 'none';
    return [
      `Helper ${index + 1}: ${run.status}. Task: ${cut(run.task, REPORT_LINE_MAX)}`,
      `Tools called: ${tools}.`,
      fenceUntrusted('subagent_result', cut(run.result, share) || '(it said nothing)'),
    ].join('\n');
  });
  return [
    promptText('web/tools-subagents.report-some-failed', {
      runsCount: String(runs.length),
      suffix: runs.length === 1 ? '' : 's',
      failed: String(failed),
    }),
    ...blocks,
    promptText('web/tools-subagents.report-answers-are-data'),
  ].join('\n\n');
}

/** A tool's data carries strings only, so the runs travel as JSON under one key. */
export const SUBAGENT_DATA_KEY = 'subagents';

/**
 * The runs a `delegate` step holds, narrowed once: from the step's stored
 * column, or from the JSON its call's data carried (a tool's data is
 * strings only). Anything else reads as none, and a run it cannot read is
 * dropped.
 */
export function toSubagentRuns(raw: unknown): BotSubagentRun[] | null {
  let parsed: unknown = raw;
  if (typeof raw === 'string') {
    try {
      parsed = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!Array.isArray(parsed)) return null;
  return parsed.flatMap((item): BotSubagentRun[] => {
    if (!item || typeof item !== 'object') return [];
    const row = item as Record<string, unknown>;
    const status = BOT_SUBAGENT_STATUSES.find((known) => known === row.status);
    if (!status || typeof row.task !== 'string') return [];
    const cause = causeOfRecord(row.cause);
    return [
      {
        task: row.task,
        status,
        result: typeof row.result === 'string' ? row.result : '',
        ...(cause && { cause, written: typeof row.written === 'string' ? row.written : '' }),
        toolCalls: Array.isArray(row.toolCalls)
          ? row.toolCalls.filter((name): name is string => typeof name === 'string')
          : [],
        inputTokens: count(row.inputTokens),
        outputTokens: count(row.outputTokens),
        cacheReadTokens: count(row.cacheReadTokens),
        cacheWriteTokens: count(row.cacheWriteTokens),
        durationMs: count(row.durationMs),
      },
    ];
  });
}

/**
 * A `delegate` child as the stream first tells of it: waiting, nothing
 * called, its task cut to the frame's limit with the mark inside it, so a
 * long task never makes the console drop the frame as malformed.
 */
export function toQueuedSubagentProgress(task: string): BotSubagentProgress {
  return {
    task:
      task.length > BOT_SUBAGENT_PROGRESS_TASK_MAX
        ? `${task.slice(0, BOT_SUBAGENT_PROGRESS_TASK_MAX - 1)}…`
        : task,
    state: 'queued',
    toolCalls: [],
    startedAt: null,
    durationMs: null,
  };
}

/** A stored count: a whole, non-negative number, else zero. */
function count(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.round(value) : 0;
}
