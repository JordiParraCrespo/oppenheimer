import type {
  BotApprovalResponseDto,
  BotAttachmentResponseDto,
  BotConversationResponseDto,
  BotFormFieldResponseDto,
  BotFormResponseDto,
  BotMessageResponseDto,
  BotPlanWindowDto,
  BotQuestionResponseDto,
  BotTurnPlanLimitsDto,
  BotTurnResponseDto,
  WorkspaceBotApprovalResponseDto,
  WorkspaceBotNoticeResponseDto,
} from '@oppenheimer/api-client';
import {
  BOT_APPROVAL_DECISIONS,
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
  BOT_SESSION_EVENT_STATES,
  BOT_TASK_WAKE_EVENTS,
  type BotAttachment,
  type BotFormField,
  type BotMessageEvent,
  PULL_REQUEST_WAKE_EVENTS,
} from '@oppenheimer/shared/schemas/bot';
import { type BotStepCause, botStepCauseSchema } from '@oppenheimer/shared/schemas/bot-step-cause';
import {
  type BotMailDraft,
  botMailDraftSchema,
  type MailPlan,
  mailPlanSchema,
} from '@oppenheimer/shared/schemas/mail';
import { parseVisual, type Visual } from '@oppenheimer/shared/schemas/visual';
import {
  BotApprovalEntity,
  BotConversationEntity,
  BotFormCardEntity,
  BotMessageEntity,
  type BotPlanLimits,
  type BotPlanWindow,
  BotQuestionCardEntity,
  type BotToolStep,
  BotTurnEntity,
  WorkspaceBotApprovalEntity,
  WorkspaceBotNoticeEntity,
} from './bot-conversation.entity';

export function toMessage(dto: BotMessageResponseDto): BotMessageEntity {
  const steps: BotToolStep[] = dto.steps.map((step) => ({
    ...step,
    mailDraft: draftOf(step.mailDraft),
    visual: visualOf(step.visual),
    rateLimit: step.rateLimit
      ? { system: step.rateLimit.system, resetAt: new Date(step.rateLimit.resetAt) }
      : null,
    subagents: step.subagents?.map((run) => ({ ...run, cause: causeOf(run.cause) })) ?? null,
    outcome: step.outcome && { ...step.outcome, cause: causeOf(step.outcome.cause) },
  }));
  return new BotMessageEntity(
    dto.id,
    dto.turnId,
    dto.role,
    dto.content,
    steps,
    new Date(dto.createdAt),
    dto.event ? toEvent(dto.event) : null,
    (dto.attachments ?? []).map(toAttachment),
    dto.reaction ?? null,
    dto.botReaction ?? null,
  );
}

/** Why a call did not do its work or waits, or why a subagent stopped, as a code; none for one this client does not know, whose words are drawn. */
function causeOf(cause: unknown): BotStepCause | undefined {
  return botStepCauseSchema.safeParse(cause).data;
}

export function toAttachment(dto: BotAttachmentResponseDto): BotAttachment {
  return { id: dto.id, mimeType: dto.mimeType, sizeBytes: dto.sizeBytes, name: dto.name };
}

/**
 * The wire's event as the union the chat draws from, kind by kind: an
 * approval, a routine's activity, a message from another bot, or the answer
 * to an ask, or a session, a pull request or a project's task the bot follows waking it. An outcome or a state
 * this client does not know reads as no event, and the chat falls back to
 * the message's first line.
 */
function toEvent(dto: NonNullable<BotMessageResponseDto['event']>): BotMessageEvent | null {
  switch (dto.kind) {
    case 'approval': {
      const outcome = BOT_EVENT_OUTCOMES.find((candidate) => candidate === dto.outcome);
      return outcome
        ? {
            kind: 'approval',
            outcome,
            tool: dto.tool,
            summary: dto.summary,
            sessionId: dto.sessionId ?? null,
            ...(dto.approvalId && { approvalId: dto.approvalId }),
            ...(dto.reason && { reason: dto.reason }),
            cause: causeOf(dto.cause),
            ...(dto.stage && { stage: dto.stage }),
          }
        : null;
    }
    case 'question': {
      const outcome = BOT_QUESTION_OUTCOMES.find((candidate) => candidate === dto.outcome);
      return outcome
        ? {
            kind: 'question',
            outcome,
            summary: dto.summary,
            answers: dto.answers.map((answer) => ({ ...answer })),
          }
        : null;
    }
    case 'form': {
      const outcome = BOT_FORM_OUTCOMES.find((candidate) => candidate === dto.outcome);
      return outcome
        ? {
            kind: 'form',
            outcome,
            title: dto.title,
            values: dto.values.map((value) => ({ ...value })),
          }
        : null;
    }
    case 'routine':
      return {
        kind: 'routine',
        activity: dto.activity,
        automationId: dto.automationId,
        runId: dto.runId ?? null,
        name: dto.name,
        reason: dto.reason ?? null,
      };
    case 'bot_message':
      return {
        kind: 'bot_message',
        fromBotId: dto.fromBotId ?? null,
        fromBotName: dto.fromBotName,
        expectsReply: dto.expectsReply,
      };
    case 'bot_reply': {
      const outcome = BOT_REPLY_OUTCOMES.find((candidate) => candidate === dto.outcome);
      return outcome
        ? {
            kind: 'bot_reply',
            fromBotId: dto.fromBotId ?? null,
            fromBotName: dto.fromBotName,
            outcome,
          }
        : null;
    }
    case 'session': {
      const state = BOT_SESSION_EVENT_STATES.find((candidate) => candidate === dto.state);
      return state
        ? {
            kind: 'session',
            subscriptionId: dto.subscriptionId,
            sessionId: dto.sessionId,
            sessionName: dto.sessionName,
            turn: dto.turn,
            state,
            match: dto.match ? { pattern: dto.match.pattern, count: dto.match.count } : null,
          }
        : null;
    }
    case 'pull_request': {
      const event = PULL_REQUEST_WAKE_EVENTS.find((candidate) => candidate === dto.event);
      return event
        ? {
            kind: 'pull_request',
            subscriptionId: dto.subscriptionId,
            githubRepoId: dto.githubRepoId,
            repository: dto.repository,
            number: dto.number,
            event,
          }
        : null;
    }
    case 'github_ask': {
      const via = BOT_GITHUB_ASK_VIAS.find((candidate) => candidate === dto.via);
      return via
        ? {
            kind: 'github_ask',
            via,
            installationId: dto.installationId,
            githubRepoId: dto.githubRepoId,
            repository: dto.repository,
            number: dto.number,
            isPullRequest: dto.isPullRequest ?? null,
            url: dto.url ?? null,
            actorLogin: dto.actorLogin,
          }
        : null;
    }
    case 'task': {
      const event = BOT_TASK_WAKE_EVENTS.find((candidate) => candidate === dto.event);
      const scope = BOT_PLAN_WATCH_SCOPES.find((candidate) => candidate === dto.scope);
      return event && scope
        ? {
            kind: 'task',
            subscriptionId: dto.subscriptionId,
            scope,
            projectId: dto.projectId,
            milestoneId: dto.milestoneId,
            taskId: dto.taskId,
            title: dto.title,
            event,
            from: dto.from,
            to: dto.to,
          }
        : null;
    }
    case 'goal': {
      const activity = BOT_GOAL_ACTIVITIES.find((candidate) => candidate === dto.activity);
      return activity
        ? {
            kind: 'goal',
            activity,
            goalId: dto.goalId,
            objective: dto.objective,
            step: dto.step,
            limit: dto.limit,
            reason: dto.reason,
          }
        : null;
    }
    case 'dream': {
      const activity = BOT_DREAM_ACTIVITIES.find((candidate) => candidate === dto.activity);
      return activity
        ? {
            kind: 'dream',
            activity,
            dreamId: dto.dreamId,
            factsBefore: dto.factsBefore,
            factsAfter: dto.factsAfter,
          }
        : null;
    }
    case 'compaction':
      return { kind: 'compaction', tokensBefore: dto.tokensBefore, tokensAfter: dto.tokensAfter };
    case 'job': {
      const state = BOT_JOB_EVENT_STATES.find((candidate) => candidate === dto.state);
      return state
        ? {
            kind: 'job',
            jobId: dto.jobId,
            name: dto.name,
            command: dto.command,
            state,
            exitCode: dto.exitCode ?? null,
            durationMs: dto.durationMs,
            published: dto.published,
          }
        : null;
    }
    case 'check_back':
      return {
        kind: 'check_back',
        chainId: dto.chainId,
        step: dto.step,
        chainStartedAt: dto.chainStartedAt,
        about: dto.about,
      };
    case 'loop': {
      const activity = BOT_LOOP_ACTIVITIES.find((candidate) => candidate === dto.activity);
      return activity
        ? {
            kind: 'loop',
            activity,
            loopId: dto.loopId,
            prompt: dto.prompt,
            intervalMinutes: dto.intervalMinutes,
            run: dto.run,
            reason: dto.reason,
          }
        : null;
    }
  }
}

export function toTurn(dto: BotTurnResponseDto): BotTurnEntity {
  return new BotTurnEntity(
    dto.id,
    dto.status,
    dto.provider,
    dto.model,
    dto.error,
    dto.inputTokens,
    dto.outputTokens,
    dto.cancelRequested,
    new Date(dto.createdAt),
    dto.startedAt ? new Date(dto.startedAt) : null,
    dto.endedAt ? new Date(dto.endedAt) : null,
    dto.contextTokens === null ? null : { tokens: dto.contextTokens, window: dto.contextWindow },
    dto.planLimits ? toPlanLimits(dto.planLimits) : null,
    dto.failure,
    dto.steer,
  );
}

function toPlanLimits(dto: BotTurnPlanLimitsDto): BotPlanLimits {
  const window = (w: BotPlanWindowDto | null): BotPlanWindow | null =>
    w ? { usedPercent: w.usedPercent, resetsAt: w.resetsAt ? new Date(w.resetsAt) : null } : null;
  return { fiveHour: window(dto.fiveHour), sevenDay: window(dto.sevenDay) };
}

export function toApproval(dto: BotApprovalResponseDto): BotApprovalEntity {
  return new BotApprovalEntity(
    dto.id,
    dto.turnId,
    dto.tool,
    dto.summary,
    dto.status,
    dto.result,
    new Date(dto.createdAt),
    {
      input: dto.input,
      subjectLabel: dto.subjectLabel,
      sharesOutside: dto.sharesOutside,
      reviewNote: dto.reviewNote,
      reviewCause: causeOf(dto.reviewCause),
      reaches: dto.reaches,
      reach: dto.reach,
      decisions: dto.availableDecisions.filter((decision) =>
        BOT_APPROVAL_DECISIONS.includes(decision),
      ),
    },
    mailOf(dto.tool, dto.input),
  );
}

export function toQuestionCard(dto: BotQuestionResponseDto): BotQuestionCardEntity {
  return new BotQuestionCardEntity(
    dto.id,
    dto.turnId,
    dto.questions.map((question) => ({
      ...question,
      options: question.options.map((option) => ({ ...option })),
    })),
    dto.summary,
    dto.status,
    new Date(dto.createdAt),
  );
}

/** One field as the response carries it, read by its kind: the keys its kind has none of go. */
function toFormField(dto: BotFormFieldResponseDto): BotFormField | null {
  const base = {
    id: dto.id,
    label: dto.label,
    placeholder: dto.placeholder,
    required: dto.required,
  };
  const words = typeof dto.default === 'string' ? dto.default : null;
  switch (dto.kind) {
    case 'number':
      return {
        ...base,
        kind: 'number',
        min: dto.min,
        max: dto.max,
        default: typeof dto.default === 'number' ? dto.default : null,
      };
    case 'select':
      return { ...base, kind: 'select', options: [...(dto.options ?? [])], default: words };
    case 'text':
    case 'textarea':
    case 'email':
    case 'date':
      return { ...base, kind: dto.kind, default: words };
    default:
      return null;
  }
}

export function toFormCard(dto: BotFormResponseDto): BotFormCardEntity {
  return new BotFormCardEntity(
    dto.id,
    dto.turnId,
    {
      title: dto.title,
      description: dto.description,
      submitLabel: dto.submitLabel,
      fields: dto.fields.flatMap((field) => {
        const read = toFormField(field);
        return read ? [read] : [];
      }),
    },
    dto.status,
    new Date(dto.createdAt),
  );
}

/** A mail call's saved draft; one that does not read as one draws no card. */
function draftOf(raw: unknown): BotMailDraft | null {
  const parsed = botMailDraftSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

/** A step's visual, checked again: one the API stored under an older schema reads as none. */
function visualOf(raw: unknown): Visual | null {
  if (raw === null || raw === undefined) return null;
  const parsed = parseVisual(raw);
  return parsed.ok ? parsed.visual : null;
}

/** The tools whose card stores the message it sends, as `input.plan`: `mail_send`, and its names before it was one tool. */
const SENDING_TOOLS = new Set(['mail_send', 'send_mail', 'send_draft']);

/** A send card's message; a plan that does not read as one draws the card's words alone. */
function mailOf(tool: string, input: Record<string, unknown>): MailPlan | null {
  if (!SENDING_TOOLS.has(tool)) return null;
  const parsed = mailPlanSchema.safeParse(input.plan);
  return parsed.success ? parsed.data : null;
}

export function toWorkspaceApproval(
  dto: WorkspaceBotApprovalResponseDto,
): WorkspaceBotApprovalEntity {
  return new WorkspaceBotApprovalEntity(
    toApproval(dto),
    dto.botId,
    dto.botName,
    dto.sessionId,
    dto.input,
  );
}

export function toWorkspaceNotice(dto: WorkspaceBotNoticeResponseDto): WorkspaceBotNoticeEntity {
  return new WorkspaceBotNoticeEntity(dto.id, dto.botId, dto.botName, dto.text, new Date(dto.at));
}

export function toConversation(dto: BotConversationResponseDto): BotConversationEntity {
  return new BotConversationEntity(
    dto.messages.map(toMessage),
    dto.turns.map(toTurn),
    dto.messageCount,
    dto.storedTextBlocks,
    dto.hasOlder,
  );
}
