import {
  BOT_APPROVAL_EVENT_STAGES,
  BOT_DREAM_ACTIVITIES,
  BOT_EVENT_OUTCOMES,
  BOT_FORM_OUTCOMES,
  BOT_GITHUB_ASK_VIAS,
  BOT_GOAL_ACTIVITIES,
  BOT_JOB_EVENT_STATES,
  BOT_LOOP_ACTIVITIES,
  BOT_PLAN_WATCH_SCOPES,
  BOT_QUESTION_OUTCOMES,
  BOT_REPLY_OUTCOMES,
  BOT_ROUTINE_ACTIVITIES,
  BOT_SESSION_EVENT_STATES,
  BOT_TASK_WAKE_EVENTS,
  type BotAnsweredQuestion,
  type BotJobState,
  type BotMessageEvent,
  type BotSubmittedFormValue,
  PULL_REQUEST_WAKE_EVENTS,
  TASK_STATUSES,
} from '@oppenheimer/shared';
import { oneOf } from '@oppenheimer/shared/json';
import { causeOfRecord } from './bot-step-cause.policy';

/**
 * The event a chat's line holds, read back from its jsonb column whatever a
 * row has: a kind or an outcome this build does not know reads as no event,
 * and a field written before it existed gets its default, never a failed read.
 */

/** A stored event, narrowed once; anything the mapper did not write reads as none. */
export function toMessageEvent(raw: Record<string, unknown> | null): BotMessageEvent | null {
  if (!raw) return null;
  if (raw.kind === 'approval') {
    const outcome = BOT_EVENT_OUTCOMES.find((known) => known === raw.outcome);
    if (!outcome) return null;
    const stage = BOT_APPROVAL_EVENT_STAGES.find((known) => known === raw.stage);
    const cause = causeOfRecord(raw.cause);
    return {
      kind: 'approval',
      outcome,
      tool: String(raw.tool ?? ''),
      summary: String(raw.summary ?? ''),
      sessionId: typeof raw.sessionId === 'string' ? raw.sessionId : null,
      ...(typeof raw.approvalId === 'string' && { approvalId: raw.approvalId }),
      ...(typeof raw.reason === 'string' && { reason: raw.reason }),
      ...(cause && { cause }),
      ...(stage && { stage }),
    };
  }
  if (raw.kind === 'question') {
    const outcome = BOT_QUESTION_OUTCOMES.find((known) => known === raw.outcome);
    if (!outcome) return null;
    return {
      kind: 'question',
      outcome,
      summary: String(raw.summary ?? ''),
      answers: Array.isArray(raw.answers) ? toAnsweredQuestions(raw.answers) : [],
    };
  }
  if (raw.kind === 'form') {
    const outcome = BOT_FORM_OUTCOMES.find((known) => known === raw.outcome);
    if (!outcome) return null;
    return {
      kind: 'form',
      outcome,
      title: String(raw.title ?? ''),
      values: Array.isArray(raw.values) ? toSubmittedValues(raw.values) : [],
    };
  }
  if (raw.kind === 'routine') {
    const activity = BOT_ROUTINE_ACTIVITIES.find((known) => known === raw.activity);
    if (!activity || typeof raw.automationId !== 'string') return null;
    return {
      kind: 'routine',
      activity,
      automationId: raw.automationId,
      runId: typeof raw.runId === 'string' ? raw.runId : null,
      name: String(raw.name ?? ''),
      reason: typeof raw.reason === 'string' ? raw.reason : null,
    };
  }
  if (raw.kind === 'bot_message') {
    return {
      kind: 'bot_message',
      fromBotId: typeof raw.fromBotId === 'string' ? raw.fromBotId : null,
      fromBotName: String(raw.fromBotName ?? ''),
      expectsReply: raw.expectsReply === true,
    };
  }
  if (raw.kind === 'bot_reply') {
    const outcome = BOT_REPLY_OUTCOMES.find((known) => known === raw.outcome);
    if (!outcome) return null;
    return {
      kind: 'bot_reply',
      fromBotId: typeof raw.fromBotId === 'string' ? raw.fromBotId : null,
      fromBotName: String(raw.fromBotName ?? ''),
      outcome,
    };
  }
  if (raw.kind === 'session') {
    const state = BOT_SESSION_EVENT_STATES.find((known) => known === raw.state);
    if (!state || typeof raw.subscriptionId !== 'string' || typeof raw.sessionId !== 'string') {
      return null;
    }
    return {
      kind: 'session',
      subscriptionId: raw.subscriptionId,
      sessionId: raw.sessionId,
      sessionName: String(raw.sessionName ?? ''),
      turn: typeof raw.turn === 'number' ? raw.turn : 0,
      state,
      ...matchOf(raw.match),
    };
  }
  if (raw.kind === 'pull_request') return pullRequestEventOf(raw);
  if (raw.kind === 'github_ask') return githubAskEventOf(raw);
  if (raw.kind === 'task') return taskEventOf(raw);
  if (raw.kind === 'goal') {
    const activity = BOT_GOAL_ACTIVITIES.find((known) => known === raw.activity);
    if (!activity || typeof raw.goalId !== 'string') return null;
    return {
      kind: 'goal',
      activity,
      goalId: raw.goalId,
      objective: String(raw.objective ?? ''),
      step: typeof raw.step === 'number' ? raw.step : 0,
      limit: typeof raw.limit === 'number' ? raw.limit : null,
      reason: typeof raw.reason === 'string' ? raw.reason : null,
    };
  }
  if (raw.kind === 'loop') {
    const activity = BOT_LOOP_ACTIVITIES.find((known) => known === raw.activity);
    if (!activity || typeof raw.loopId !== 'string') return null;
    return {
      kind: 'loop',
      activity,
      loopId: raw.loopId,
      prompt: String(raw.prompt ?? ''),
      intervalMinutes: typeof raw.intervalMinutes === 'number' ? raw.intervalMinutes : null,
      run: typeof raw.run === 'number' ? raw.run : 0,
      reason: typeof raw.reason === 'string' ? raw.reason : null,
    };
  }
  if (raw.kind === 'check_back') {
    if (typeof raw.chainId !== 'string' || typeof raw.chainStartedAt !== 'string') return null;
    return {
      kind: 'check_back',
      chainId: raw.chainId,
      step: typeof raw.step === 'number' ? raw.step : 0,
      chainStartedAt: raw.chainStartedAt,
      about: String(raw.about ?? ''),
      ...(raw.ended === 'expired' ? { ended: 'expired' as const } : {}),
    };
  }
  if (raw.kind === 'job') {
    if (typeof raw.jobId !== 'string' || !isJobState(raw.state)) return null;
    return {
      kind: 'job',
      jobId: raw.jobId,
      name: String(raw.name ?? ''),
      command: String(raw.command ?? ''),
      state: raw.state,
      exitCode: typeof raw.exitCode === 'number' ? raw.exitCode : null,
      durationMs: typeof raw.durationMs === 'number' ? raw.durationMs : 0,
      published: Array.isArray(raw.published)
        ? raw.published.filter((path): path is string => typeof path === 'string')
        : [],
    };
  }
  if (raw.kind === 'dream') {
    const activity = BOT_DREAM_ACTIVITIES.find((known) => known === raw.activity);
    if (!activity || typeof raw.dreamId !== 'string') return null;
    return {
      kind: 'dream',
      activity,
      dreamId: raw.dreamId,
      factsBefore: typeof raw.factsBefore === 'number' ? raw.factsBefore : 0,
      factsAfter: typeof raw.factsAfter === 'number' ? raw.factsAfter : 0,
    };
  }
  if (raw.kind === 'compaction') {
    return {
      kind: 'compaction',
      tokensBefore: typeof raw.tokensBefore === 'number' ? raw.tokensBefore : 0,
      tokensAfter: typeof raw.tokensAfter === 'number' ? raw.tokensAfter : 0,
    };
  }
  return null;
}

/** A stored pull request event, narrowed once; one the mapper did not write reads as none. */
function pullRequestEventOf(raw: Record<string, unknown>): BotMessageEvent | null {
  const event = PULL_REQUEST_WAKE_EVENTS.find((known) => known === raw.event);
  const { subscriptionId, githubRepoId, number } = raw;
  if (!event || typeof subscriptionId !== 'string' || typeof githubRepoId !== 'string') return null;
  if (typeof number !== 'number') return null;
  return {
    kind: 'pull_request',
    subscriptionId,
    githubRepoId,
    repository: String(raw.repository ?? ''),
    number,
    event,
  };
}

/** A stored ask on GitHub, narrowed once; one the mapper did not write reads as none. */
function githubAskEventOf(raw: Record<string, unknown>): BotMessageEvent | null {
  const via = BOT_GITHUB_ASK_VIAS.find((known) => known === raw.via);
  const { installationId, githubRepoId, number, actorLogin } = raw;
  if (!via || typeof installationId !== 'string' || typeof githubRepoId !== 'string') return null;
  if (typeof number !== 'number' || typeof actorLogin !== 'string') return null;
  return {
    kind: 'github_ask',
    via,
    installationId,
    githubRepoId,
    repository: String(raw.repository ?? ''),
    number,
    isPullRequest: typeof raw.isPullRequest === 'boolean' ? raw.isPullRequest : null,
    url: typeof raw.url === 'string' ? raw.url : null,
    actorLogin,
  };
}

/** A stored task event, narrowed once; one the mapper did not write reads as none. */
function taskEventOf(raw: Record<string, unknown>): BotMessageEvent | null {
  const event = BOT_TASK_WAKE_EVENTS.find((known) => known === raw.event);
  const scope = BOT_PLAN_WATCH_SCOPES.find((known) => known === raw.scope);
  const { subscriptionId, projectId, taskId } = raw;
  if (!event || !scope || typeof subscriptionId !== 'string') return null;
  if (typeof projectId !== 'string' || typeof taskId !== 'string') return null;
  const status = (value: unknown) => oneOf(TASK_STATUSES, value);
  return {
    kind: 'task',
    subscriptionId,
    scope,
    projectId,
    milestoneId: typeof raw.milestoneId === 'string' ? raw.milestoneId : null,
    taskId,
    title: String(raw.title ?? ''),
    event,
    from: status(raw.from),
    to: status(raw.to),
  };
}

/** A stored match, narrowed once: a pattern and a positive count, or no `match` key at all. */
function matchOf(raw: unknown): { match?: { pattern: string; count: number } } {
  if (typeof raw !== 'object' || raw === null) return {};
  const { pattern, count } = raw as Record<string, unknown>;
  return typeof pattern === 'string' && typeof count === 'number' && count > 0
    ? { match: { pattern, count } }
    : {};
}

function isJobState(value: unknown): value is BotJobState {
  return typeof value === 'string' && (BOT_JOB_EVENT_STATES as readonly string[]).includes(value);
}

/** An answered card's questions and answers in words, narrowed once; anything else is dropped. */
function toAnsweredQuestions(raw: readonly unknown[]): BotAnsweredQuestion[] {
  return raw.flatMap((item) => {
    if (!item || typeof item !== 'object') return [];
    const { question, answer } = item as Record<string, unknown>;
    return typeof question === 'string' && typeof answer === 'string' ? [{ question, answer }] : [];
  });
}

/** A submitted form's labels and values in words, narrowed once; anything else is dropped. */
function toSubmittedValues(raw: readonly unknown[]): BotSubmittedFormValue[] {
  return raw.flatMap((item) => {
    if (!item || typeof item !== 'object') return [];
    const { label, value } = item as Record<string, unknown>;
    return typeof label === 'string' && typeof value === 'string' ? [{ label, value }] : [];
  });
}
