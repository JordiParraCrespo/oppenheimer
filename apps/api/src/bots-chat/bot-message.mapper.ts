import { Injectable } from '@nestjs/common';
import type { BotSteer } from '@oppenheimer/backend-agents';
import { storableJson, storableText } from '@oppenheimer/backend-core';
import type { Mapper } from '@oppenheimer/backend-ddd';
import {
  BOT_APPROVAL_EVENT_STAGES,
  BOT_DREAM_ACTIVITIES,
  BOT_EVENT_OUTCOMES,
  BOT_FORM_OUTCOMES,
  BOT_GITHUB_ASK_VIAS,
  BOT_GOAL_ACTIVITIES,
  BOT_IMAGE_MIME_TYPES,
  BOT_JOB_EVENT_STATES,
  BOT_LOOP_ACTIVITIES,
  BOT_PLAN_WATCH_SCOPES,
  BOT_QUESTION_OUTCOMES,
  BOT_REPLY_OUTCOMES,
  BOT_ROUTINE_ACTIVITIES,
  BOT_SESSION_EVENT_STATES,
  BOT_SUBAGENT_PROGRESS_TASK_MAX,
  BOT_SUBAGENT_STATUSES,
  BOT_TASK_WAKE_EVENTS,
  type BotAnsweredQuestion,
  type BotAttachment,
  type BotJobState,
  type BotMailDraft,
  type BotMessageEvent,
  type BotMessageRole,
  type BotSubagentProgress,
  type BotSubagentRun,
  type BotSubmittedFormValue,
  botMailDraftSchema,
  PULL_REQUEST_WAKE_EVENTS,
  parseVisual,
  TASK_STATUSES,
  type Visual,
} from '@oppenheimer/shared';
import { BotMessageOrmEntity } from './database/bot-message.orm-entity';
import type { BotSteerTaken } from './database/bot-turn.repository.port';
import type { ChannelTurnLine } from './domain/bot-channel-turn.policy';
import {
  BOT_PENDING_MEDIA_KINDS,
  BotMessageEntity,
  type BotPendingMedia,
  type BotToolStep,
} from './domain/bot-message.entity';
import { rateLimitOfRecord } from './domain/bot-rate-limit.policy';
import type { SummarizableMessage } from './domain/bot-summary.policy';
import { ENDED_TURN_STATUSES } from './domain/bot-turn.entity';
import { BotAttachmentResponseDto } from './dtos/bot-attachment.response.dto';
import {
  BotApprovalEventResponseDto,
  BotCheckBackEventResponseDto,
  BotCompactionEventResponseDto,
  BotDreamEventResponseDto,
  BotFormEventResponseDto,
  BotGithubAskEventResponseDto,
  BotGoalEventResponseDto,
  BotJobEventResponseDto,
  BotLoopEventResponseDto,
  type BotMessageEventResponseDto,
  BotMessageResponseDto,
  BotPeerMessageEventResponseDto,
  BotPeerReplyEventResponseDto,
  BotPullRequestEventResponseDto,
  BotQuestionEventResponseDto,
  BotRoutineEventResponseDto,
  BotSessionEventResponseDto,
  BotTaskEventResponseDto,
} from './dtos/bot-message.response.dto';

@Injectable()
export class BotMessageMapper
  implements Mapper<BotMessageEntity, BotMessageOrmEntity, BotMessageResponseDto>
{
  toPersistence(entity: BotMessageEntity): BotMessageOrmEntity {
    const record = new BotMessageOrmEntity();
    record.id = entity.id;
    record.organizationId = entity.organizationId;
    record.botId = entity.botId;
    record.conversationId = entity.conversationId;
    record.turnId = entity.turnId;
    record.role = entity.role;
    // Postgres refuses a NUL or a lone surrogate in either column (#728).
    record.content = storableText(entity.content);
    record.steps = storableJson(entity.steps).map((step) => ({
      callId: step.callId,
      name: step.name,
      input: step.input,
      output: step.output,
      isError: step.isError,
      sessionId: step.sessionId,
      subagents: step.subagents,
      allowedBy: step.allowedBy,
      mailDraft: step.mailDraft,
      visual: step.visual,
      rateLimit: rateLimitRecordOf(step),
    }));
    record.position = entity.position;
    record.event = entity.event ? { ...entity.event } : null;
    record.attachments = entity.attachments.map((attachment) => ({ ...attachment }));
    record.pendingMedia = entity.pendingMedia
      ? {
          kind: entity.pendingMedia.kind,
          ...(entity.pendingMedia.quote && { quote: storableText(entity.pendingMedia.quote) }),
        }
      : null;
    record.reaction = entity.reaction;
    record.botReaction = entity.botReaction;
    return record;
  }

  toDomain(record: BotMessageOrmEntity): BotMessageEntity {
    return BotMessageEntity.create({
      id: record.id,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      props: {
        organizationId: record.organizationId,
        botId: record.botId,
        conversationId: record.conversationId,
        turnId: record.turnId,
        role: record.role as BotMessageRole,
        content: record.content,
        steps: (record.steps ?? []).map(toStep),
        position: record.position,
        event: toEvent(record.event),
        attachments: (record.attachments ?? []).flatMap(toAttachment),
        pendingMedia: toPendingMedia(record.pendingMedia),
        reaction: record.reaction ?? null,
        botReaction: record.botReaction ?? null,
      },
    });
  }

  toResponse(entity: BotMessageEntity): BotMessageResponseDto {
    const dto = new BotMessageResponseDto();
    dto.id = entity.id;
    dto.turnId = entity.turnId;
    dto.role = entity.role;
    dto.content = entity.content;
    dto.steps = entity.steps.map((step) => ({
      callId: step.callId,
      name: step.name,
      input: step.input,
      output: step.output,
      isError: step.isError,
      sessionId: step.sessionId,
      subagents: step.subagents,
      allowedBy: step.allowedBy,
      mailDraft: step.mailDraft,
      visual: step.visual,
      rateLimit: rateLimitRecordOf(step),
    }));
    dto.event = entity.event ? toEventResponse(entity.event) : null;
    dto.reaction = entity.reaction;
    dto.botReaction = entity.botReaction;
    dto.attachments = entity.attachments.map((attachment) =>
      Object.assign(new BotAttachmentResponseDto(), attachment),
    );
    dto.createdAt = entity.createdAt.toISOString();
    return dto;
  }

  /**
   * A stored message as the summary weighs it, with whether its turn (in
   * `turnStatus`) has ended; a line outside any turn has none to wait for.
   */
  toSummarizable(record: BotMessageOrmEntity, turnStatus: unknown): SummarizableMessage {
    const message = this.toDomain(record);
    return {
      id: message.id,
      role: message.role,
      content: message.content,
      steps: message.steps,
      createdAt: message.createdAt,
      turnEnded:
        message.turnId === null || ENDED_TURN_STATUSES.some((status) => status === turnStatus),
    };
  }

  /** A stored text or activity line, as a channel turn's end reads it (`unsentTexts`). */
  toChannelTurnLine(record: Pick<BotMessageOrmEntity, 'role' | 'content'>): ChannelTurnLine {
    return { role: record.role === 'activity' ? 'activity' : 'assistant', content: record.content };
  }

  /**
   * A steer a running turn took, as its engine hands it to the model: its
   * words, under the stored message's id, which `steered` hands back so the
   * transcript can place that message.
   */
  toEngineSteer(taken: BotSteerTaken): BotSteer {
    return { id: taken.messageId, text: taken.text };
  }
}

/** A stored step, narrowed once: what the column holds is what the mapper wrote. */
function toStep(raw: Record<string, unknown>): BotToolStep {
  return {
    callId: String(raw.callId ?? ''),
    name: String(raw.name ?? ''),
    input: raw.input ?? null,
    output: typeof raw.output === 'string' ? raw.output : null,
    isError: raw.isError === true,
    sessionId: typeof raw.sessionId === 'string' ? raw.sessionId : null,
    subagents: toSubagentRuns(raw.subagents),
    allowedBy: typeof raw.allowedBy === 'string' ? raw.allowedBy : null,
    mailDraft: toMailDraft(raw.mailDraft),
    visual: toVisual(raw.visual),
    rateLimit: rateLimitOfRecord(raw.rateLimit),
  };
}

/** A step's limit as the column and the response hold it: the time as ISO. */
function rateLimitRecordOf(step: BotToolStep): { system: string; resetAt: string } | null {
  return step.rateLimit
    ? { system: step.rateLimit.system, resetAt: step.rateLimit.resetAt.toISOString() }
    : null;
}

/**
 * The visual a `show_visual` step holds, narrowed once: from the step's
 * stored column, or from the JSON its call's data carried, checked against
 * the one schema. Anything else reads as none.
 */
export function toVisual(raw: unknown): Visual | null {
  let value = raw;
  if (typeof raw === 'string') {
    try {
      value = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (value === null || value === undefined) return null;
  const parsed = parseVisual(value);
  return parsed.ok ? parsed.visual : null;
}

/**
 * The draft a mail step holds, narrowed once: from the step's stored column,
 * or from the JSON its call's data carried. Anything else reads as none.
 */
export function toMailDraft(raw: unknown): BotMailDraft | null {
  let value = raw;
  if (typeof raw === 'string') {
    try {
      value = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  const parsed = botMailDraftSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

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
    return [
      {
        task: row.task,
        status,
        result: typeof row.result === 'string' ? row.result : '',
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

/**
 * The images a `show_image` call stored, narrowed once from the JSON its
 * data carried (a tool's data is strings only). Anything else reads as none,
 * and an image it cannot read is dropped.
 */
export function toShownImages(raw: string | undefined): BotAttachment[] {
  if (!raw) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  return parsed.flatMap((item) =>
    item && typeof item === 'object' ? toAttachment(item as Record<string, unknown>) : [],
  );
}

/** A stored attachment, narrowed once; one the mapper did not write is dropped. */
function toAttachment(raw: Record<string, unknown>): BotAttachment[] {
  const mimeType = BOT_IMAGE_MIME_TYPES.find((known) => known === raw.mimeType);
  if (!mimeType || typeof raw.id !== 'string') return [];
  return [
    {
      id: raw.id,
      mimeType,
      sizeBytes: typeof raw.sizeBytes === 'number' ? raw.sizeBytes : 0,
      name: typeof raw.name === 'string' ? raw.name : '',
    },
  ];
}

/** An event as the response carries it: the kind it is, with that kind's fields only. */
function toEventResponse(event: BotMessageEvent): BotMessageEventResponseDto {
  switch (event.kind) {
    case 'approval':
      return Object.assign(new BotApprovalEventResponseDto(), event);
    case 'question':
      return Object.assign(new BotQuestionEventResponseDto(), event);
    case 'form':
      return Object.assign(new BotFormEventResponseDto(), event);
    case 'routine':
      return Object.assign(new BotRoutineEventResponseDto(), event);
    case 'bot_message':
      return Object.assign(new BotPeerMessageEventResponseDto(), event);
    case 'bot_reply':
      return Object.assign(new BotPeerReplyEventResponseDto(), event);
    case 'session':
      return Object.assign(new BotSessionEventResponseDto(), event);
    case 'pull_request':
      return Object.assign(new BotPullRequestEventResponseDto(), event);
    case 'github_ask':
      return Object.assign(new BotGithubAskEventResponseDto(), event);
    case 'task':
      return Object.assign(new BotTaskEventResponseDto(), event);
    case 'goal':
      return Object.assign(new BotGoalEventResponseDto(), event);
    case 'loop':
      return Object.assign(new BotLoopEventResponseDto(), event);
    case 'check_back':
      return Object.assign(new BotCheckBackEventResponseDto(), event);
    case 'job':
      return Object.assign(new BotJobEventResponseDto(), event);
    case 'dream':
      return Object.assign(new BotDreamEventResponseDto(), event);
    case 'compaction':
      return Object.assign(new BotCompactionEventResponseDto(), event);
  }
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

/** A stored event, narrowed once; anything the mapper did not write reads as none. */
function toEvent(raw: Record<string, unknown> | null): BotMessageEvent | null {
  if (!raw) return null;
  if (raw.kind === 'approval') {
    const outcome = BOT_EVENT_OUTCOMES.find((known) => known === raw.outcome);
    if (!outcome) return null;
    const stage = BOT_APPROVAL_EVENT_STAGES.find((known) => known === raw.stage);
    return {
      kind: 'approval',
      outcome,
      tool: String(raw.tool ?? ''),
      summary: String(raw.summary ?? ''),
      sessionId: typeof raw.sessionId === 'string' ? raw.sessionId : null,
      ...(typeof raw.approvalId === 'string' && { approvalId: raw.approvalId }),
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
  const status = (value: unknown) => TASK_STATUSES.find((known) => known === value) ?? null;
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

/** A stored pending media, or null for none or a kind this version does not read. */
function toPendingMedia(value: Record<string, unknown> | null | undefined): BotPendingMedia | null {
  const kind = BOT_PENDING_MEDIA_KINDS.find((known) => known === value?.kind);
  if (!kind) return null;
  const quote = typeof value?.quote === 'string' && value.quote.trim() ? value.quote : null;
  return quote ? { kind, quote } : { kind };
}

function isJobState(value: unknown): value is BotJobState {
  return typeof value === 'string' && (BOT_JOB_EVENT_STATES as readonly string[]).includes(value);
}
