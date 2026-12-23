import {
  type BotApprovalResponseDto,
  type BotAttachmentResponseDto,
  type BotConversationResponseDto,
  type BotDocumentResponseDto,
  type BotDocumentRevisionResponseDto,
  type BotFormFieldResponseDto,
  type BotFormResponseDto,
  type BotGroupResponseDto,
  type BotMemoryFactResponseDto,
  type BotMessageResponseDto,
  type BotPermissionsResponseDto,
  type BotPlanWindowDto,
  type BotQuestionResponseDto,
  type BotResponseDto,
  type BotRoutineResponseDto,
  type BotSkillResponseDto,
  type BotTurnPlanLimitsDto,
  type BotTurnResponseDto,
  type ChatgptLoginResponseDto,
  heyApiSdk,
  type ModelProviderCredentialResponseDto,
  type PersonAboutResponseDto,
  type PersonFactPageResponseDto,
  type RoutineWebhookResponseDto,
  type WorkspaceBotApprovalResponseDto,
  type WorkspaceBotNoticeResponseDto,
} from '@oppenheimer/api-client';
import {
  AppError,
  callApi,
  type EventSourceFactory,
  searchQueryOf,
  walkPages,
} from '@oppenheimer/frontend-core/kernel';
import { PAGINATION } from '@oppenheimer/shared/constants';
import type { BotRoutineOrder } from '@oppenheimer/shared/schemas/automation';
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
  BOTS_QUERY_MAX,
  type BotApprovalDecision,
  type BotAttachment,
  type BotDocumentName,
  type BotFormField,
  type BotFormValues,
  type BotGoal,
  type BotLoop,
  type BotMemoryDreamState,
  type BotMessageEvent,
  type BotPermissionRuleEffect,
  type BotProvider,
  type BotQuestionAnswer,
  type BotSection,
  type BotToolDecision,
  type BotUsage,
  PULL_REQUEST_WAKE_EVENTS,
} from '@oppenheimer/shared/schemas/bot';
import type {
  BotComputerFileResponse,
  BotComputerResponse,
} from '@oppenheimer/shared/schemas/bot-computer';
import {
  type BotMailDraft,
  botMailDraftSchema,
  type MailPlan,
  mailPlanSchema,
} from '@oppenheimer/shared/schemas/mail';
import type { ModelProvider } from '@oppenheimer/shared/schemas/model-provider';
import type { PlacesUsage } from '@oppenheimer/shared/schemas/places-usage';
import type {
  UtilityModelSettings,
  UtilityModelSettingsDto,
} from '@oppenheimer/shared/schemas/utility-model';
import { parseVisual, type Visual } from '@oppenheimer/shared/schemas/visual';
import { inject, injectable, optional } from 'inversify';
import { TOKENS } from '../../di/tokens';
import type {
  AutomationListFilter,
  AutomationPage,
  ListPageOf,
} from '../automations/automation.entity';
import { triggerOf } from '../automations/automations.repository';
import { readEvery } from '../read-every';
import {
  BotDocumentEntity,
  BotDocumentRevisionEntity,
  BotEntity,
  type BotFollowUpPage,
  type BotFollowUpsQuery,
  BotGroupEntity,
  type BotListPage,
  type BotListWalk,
  BotMemoryFactEntity,
  type BotRevisionPage,
  BotRoutineEntity,
  type BotRoutineWebhook,
  BotSkillEntity,
  ChatgptLoginEntity,
  type ChatgptLoginState,
  type CreateBotSkillInput,
  type IssuedBotRoutineWebhook,
  ModelProviderEntity,
  ModelProviderKeyEntity,
  type PersonAbout,
  type PersonFactPage,
  type SaveBotDocumentInput,
  type UpdateBotFactInput,
  type UpdateBotInput,
  type UpdateBotSkillInput,
} from './bot.entity';
import type { BotComputerTarget } from './bot-computer';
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
import { BotPermissionsEntity } from './bot-permissions.entity';
import { BotsErrors } from './bots.errors';
import { readNdjson } from './ndjson';
import { BotStream } from './stream/bot-stream';

/** What the sidebar shows of the bots: which are working, which wait on you. */
export interface BotActivity {
  working: readonly string[];
  waitingOnYou: readonly string[];
}

function toBot(dto: BotResponseDto): BotEntity {
  return new BotEntity(
    dto.id,
    dto.name,
    dto.description,
    dto.avatarColor,
    dto.groupId,
    dto.position,
    dto.homeHostId,
    dto.provider,
    dto.model,
    dto.effort,
    dto.permission,
    dto.learnAutomatically,
    new Date(dto.createdAt),
    new Date(dto.updatedAt),
    new Date(dto.lastActivityAt),
    dto.lastMessagePreview,
    dto.sections,
    dto.avatarFace,
    dto.unread,
    dto.urgentNoticesTo ?? null,
    dto.runtime,
  );
}

function toProvider(dto: ModelProviderCredentialResponseDto): ModelProviderEntity {
  return new ModelProviderEntity(
    dto.provider,
    dto.configured,
    dto.keyHint,
    dto.updatedAt ? new Date(dto.updatedAt) : null,
    dto.isDefault,
    dto.keys.map(
      (key) =>
        new ModelProviderKeyEntity(key.id, key.keyHint, key.spentAt ? new Date(key.spentAt) : null),
    ),
  );
}

function toChatgptLogin(dto: ChatgptLoginResponseDto): ChatgptLoginEntity {
  return new ChatgptLoginEntity(
    dto.flowId,
    dto.userCode,
    dto.verificationUrl,
    dto.intervalSeconds,
    new Date(dto.expiresAt),
  );
}

function toGroup(dto: BotGroupResponseDto): BotGroupEntity {
  return new BotGroupEntity(dto.id, dto.name, dto.position, new Date(dto.createdAt));
}

function toDocument(dto: BotDocumentResponseDto): BotDocumentEntity {
  return new BotDocumentEntity(
    dto.name,
    dto.content,
    dto.revision,
    dto.updatedBy,
    new Date(dto.updatedAt),
  );
}

function toRevision(dto: BotDocumentRevisionResponseDto): BotDocumentRevisionEntity {
  return new BotDocumentRevisionEntity(
    dto.id,
    dto.name,
    dto.revision,
    dto.content,
    dto.author,
    dto.note,
    dto.revertedFrom,
    new Date(dto.createdAt),
  );
}

function toRoutine(dto: BotRoutineResponseDto): BotRoutineEntity {
  return new BotRoutineEntity(
    dto.id,
    dto.botId,
    dto.name,
    dto.prompt,
    dto.status,
    dto.pausedReason != null,
    dto.nextRunAt ? new Date(dto.nextRunAt) : null,
    dto.triggers.flatMap((trigger) => triggerOf(trigger) ?? []),
    dto.lastRun ? { status: dto.lastRun.status, createdAt: new Date(dto.lastRun.createdAt) } : null,
    new Date(dto.updatedAt),
    dto.webhook ? toRoutineWebhook(dto.webhook) : null,
    dto.recentRuns.map((run) => ({
      id: run.id,
      status: run.status,
      skipReason: run.skipReason ?? null,
      report: run.report ?? null,
      notice: run.notice ?? null,
      createdAt: new Date(run.createdAt),
    })),
    dto.pausedReason ?? null,
  );
}

function toRoutineWebhook(dto: RoutineWebhookResponseDto): BotRoutineWebhook {
  return {
    tokenPrefix: dto.tokenPrefix,
    signed: dto.signed,
    issuedAt: new Date(dto.issuedAt),
    lastReceivedAt: dto.lastReceivedAt ? new Date(dto.lastReceivedAt) : null,
  };
}

function toFact(dto: BotMemoryFactResponseDto): BotMemoryFactEntity {
  return new BotMemoryFactEntity(
    dto.id,
    dto.content,
    dto.source,
    dto.tier,
    dto.scope,
    dto.botId,
    new Date(dto.createdAt),
    new Date(dto.updatedAt),
  );
}

function toPersonAbout(dto: PersonAboutResponseDto): PersonAbout {
  return { about: dto.about, updatedAt: dto.updatedAt ? new Date(dto.updatedAt) : null };
}

function toPersonFactPage(dto: PersonFactPageResponseDto): PersonFactPage {
  return {
    facts: dto.data.map(toFact),
    nextCursor: dto.meta.nextCursor,
    total: dto.meta.total,
  };
}

function toSkill(dto: BotSkillResponseDto): BotSkillEntity {
  return new BotSkillEntity(
    dto.id,
    dto.name,
    dto.description,
    dto.body,
    dto.userInvocable,
    dto.modelInvocable,
    dto.source,
    new Date(dto.createdAt),
    new Date(dto.updatedAt),
    dto.pinned,
    dto.archivedAt ? new Date(dto.archivedAt) : null,
  );
}

function toMessage(dto: BotMessageResponseDto): BotMessageEntity {
  const steps: BotToolStep[] = dto.steps.map((step) => ({
    ...step,
    mailDraft: draftOf(step.mailDraft),
    visual: visualOf(step.visual),
    rateLimit: step.rateLimit
      ? { system: step.rateLimit.system, resetAt: new Date(step.rateLimit.resetAt) }
      : null,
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

function toAttachment(dto: BotAttachmentResponseDto): BotAttachment {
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

function toTurn(dto: BotTurnResponseDto): BotTurnEntity {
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

function toApproval(dto: BotApprovalResponseDto): BotApprovalEntity {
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
      reaches: dto.reaches,
      reach: dto.reach,
      decisions: dto.availableDecisions.filter((decision) =>
        BOT_APPROVAL_DECISIONS.includes(decision),
      ),
    },
    mailOf(dto.tool, dto.input),
  );
}

function toQuestionCard(dto: BotQuestionResponseDto): BotQuestionCardEntity {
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

function toFormCard(dto: BotFormResponseDto): BotFormCardEntity {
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

function toPermissions(dto: BotPermissionsResponseDto): BotPermissionsEntity {
  return new BotPermissionsEntity(
    dto.preset,
    dto.tools.map((tool) => ({ ...tool })),
    dto.grants.map((grant) => ({ ...grant, createdAt: new Date(grant.createdAt) })),
    dto.rules.map((rule) => ({ ...rule, createdAt: new Date(rule.createdAt) })),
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

function toWorkspaceApproval(dto: WorkspaceBotApprovalResponseDto): WorkspaceBotApprovalEntity {
  return new WorkspaceBotApprovalEntity(
    toApproval(dto),
    dto.botId,
    dto.botName,
    dto.sessionId,
    dto.input,
  );
}

function toWorkspaceNotice(dto: WorkspaceBotNoticeResponseDto): WorkspaceBotNoticeEntity {
  return new WorkspaceBotNoticeEntity(dto.id, dto.botId, dto.botName, dto.text, new Date(dto.at));
}

/** The export's lines as messages; a line that cannot be read fails the export. */
async function* readMessages(body: ReadableStream<Uint8Array>): AsyncIterable<BotMessageEntity> {
  try {
    for await (const line of readNdjson(body)) yield toMessage(line as BotMessageResponseDto);
  } catch (error) {
    throw new AppError(BotsErrors.EXPORT_CONVERSATION_FAILED, { cause: error });
  }
}

function toConversation(dto: BotConversationResponseDto): BotConversationEntity {
  return new BotConversationEntity(
    dto.messages.map(toMessage),
    dto.turns.map(toTurn),
    dto.messageCount,
    dto.storedTextBlocks,
    dto.hasOlder,
  );
}

/** The workspace routines list's filters, with the one bot it may be narrowed to. */
export interface RoutinesFilter extends AutomationListFilter {
  botId?: string;
}

/** One page of every bot's routines, with the pills' counts and the facets. */
export type RoutinePage = Omit<AutomationPage, 'items'> & { items: BotRoutineEntity[] };

/** How far {@link BotsRepository.findEvery} walks: a thousand bots, and as many groups. */
const WALK_PAGES_MAX = 10;

/** What a list of bots, or of their groups, is narrowed to and which page of it is read. */
export interface BotListFilter {
  q?: string;
  /** 1-based; the first without it. */
  page?: number;
  limit?: number;
}

function botListQueryOf(filter: BotListFilter) {
  const q = filter.q ? searchQueryOf(filter.q, BOTS_QUERY_MAX) : '';
  return {
    ...(q ? { q } : {}),
    ...(filter.page ? { page: filter.page } : {}),
    ...(filter.limit ? { limit: filter.limit } : {}),
  };
}

function pageOf<TRow>(
  items: TRow[],
  meta: { total: number; page: number; totalPages: number },
): BotListPage<TRow> {
  return { items, total: meta.total, next: meta.page < meta.totalPages ? meta.page + 1 : null };
}

/**
 * The workspace's bots, their sidebar groups, their two documents and what they
 * remember. Every call is the API's; nothing here holds a rule of its own, so
 * there is no service.
 */
@injectable()
export class BotsRepository {
  constructor(
    @inject(TOKENS.ApiBaseUrl)
    @optional()
    private readonly apiBaseUrl: string = '',
    @inject(TOKENS.EventSourceFactory)
    @optional()
    private readonly sourceFactory?: EventSourceFactory,
  ) {}

  /**
   * The newest messages of the chat, oldest first, and their turns; with
   * `before` (a message of it), the page just older than that one.
   */
  findConversation(id: string, before?: string): Promise<BotConversationEntity> {
    return callApi(BotsErrors.FETCH_CONVERSATION_FAILED, async (api) => {
      const data = await api.body(
        heyApiSdk.findBotConversation({ path: { id }, query: before ? { before } : undefined }),
      );
      return toConversation(data);
    });
  }

  /**
   * The whole chat, oldest first, for an export: the chat's own read holds
   * only the newest. The API sends one message per line, and each is handed
   * on as it arrives, so the conversation is never held here as a whole.
   */
  exportConversation(id: string): Promise<AsyncIterable<BotMessageEntity>> {
    return callApi(BotsErrors.EXPORT_CONVERSATION_FAILED, async (api) => {
      const body = await api.body(
        heyApiSdk.exportBotConversation({ path: { id }, parseAs: 'stream' }),
      );
      return readMessages(body as unknown as ReadableStream<Uint8Array>);
    });
  }

  /** Clear history: the chat is erased; soul, instructions and memory stay. */
  clearConversation(id: string): Promise<void> {
    return callApi(BotsErrors.CLEAR_CONVERSATION_FAILED, async (api) => {
      await api.result(heyApiSdk.clearBotConversation({ path: { id } }));
    });
  }

  /**
   * Says `content` to the bot, with the images uploaded for it
   * (`uploadImage`): a turn, queued behind any it has not finished, or with
   * `steer` taken into the turn under way at its next tool call (words
   * alone). The browser's time zone goes with it, so the bot tells the time
   * where you are.
   */
  sendMessage(
    id: string,
    content: string,
    attachmentIds: readonly string[] = [],
    steer = false,
  ): Promise<BotTurnEntity> {
    return callApi(BotsErrors.SEND_FAILED, async (api) => {
      const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
      const data = await api.body(
        heyApiSdk.sendBotMessage({
          path: { id },
          body: { content, attachmentIds: [...attachmentIds], timeZone, steer },
        }),
      );
      return toTurn(data);
    });
  }

  /** An image picked for a message, stored until it is sent; the API judges its bytes. */
  uploadImage(id: string, file: Blob): Promise<BotAttachment> {
    return callApi(BotsErrors.UPLOAD_IMAGE_FAILED, async (api) => {
      return toAttachment(
        await api.body(heyApiSdk.uploadBotAttachment({ path: { id }, body: { file } })),
      );
    });
  }

  /** An image's bytes, for the chat to draw: the API serves them only to whoever may see them. */
  readImage(id: string, attachmentId: string): Promise<Blob> {
    return callApi(BotsErrors.READ_IMAGE_FAILED, async (api) => {
      const body = await api.body(
        heyApiSdk.readBotAttachment({ path: { id, attachmentId }, parseAs: 'blob' }),
      );
      return body as unknown as Blob;
    });
  }

  /** Stop: a queued turn ends now, a running one at its next step. */
  cancelTurn(id: string, turnId: string): Promise<BotTurnEntity> {
    return callApi(BotsErrors.STOP_FAILED, async (api) => {
      const data = await api.body(heyApiSdk.cancelBotTurn({ path: { id, turnId } }));
      return toTurn(data);
    });
  }

  /** The workspace's pending cards across the bots the caller may read, newest first. */
  findWorkspacePendingApprovals(): Promise<WorkspaceBotApprovalEntity[]> {
    return callApi(BotsErrors.FETCH_APPROVALS_FAILED, async (api) => {
      const data = await readEvery(api, (query) =>
        heyApiSdk.findWorkspaceBotApprovalsPage({ query: { status: 'pending', ...query } }),
      );
      return data.map(toWorkspaceApproval);
    });
  }

  /** Which of the bots the caller may read are working, and which wait on them. */
  findActivity(): Promise<BotActivity> {
    return callApi(BotsErrors.FETCH_LIST_FAILED, async (api) => {
      const data = await api.body(heyApiSdk.findBotActivity());
      return { working: data.working, waitingOnYou: data.waitingOnYou };
    });
  }

  /** The bot's chat read as of now, on every device. */
  acknowledge(id: string): Promise<void> {
    return callApi(BotsErrors.FETCH_FAILED, async (api) => {
      await api.body(heyApiSdk.acknowledgeBot({ path: { id } }));
    });
  }

  /** Each bot's latest line to the person, on the bots the caller may read, newest first. */
  findWorkspaceNotices(): Promise<WorkspaceBotNoticeEntity[]> {
    return callApi(BotsErrors.FETCH_NOTICES_FAILED, async (api) => {
      const data = await readEvery(api, (query) =>
        heyApiSdk.findWorkspaceBotNoticesPage({ query }),
      );
      return data.map(toWorkspaceNotice);
    });
  }

  /** The goal the bot set itself and keeps working toward; null when it has none. */
  findGoal(id: string): Promise<BotGoal | null> {
    return callApi(BotsErrors.FETCH_GOAL_FAILED, async (api) => {
      const { goal } = await api.body(heyApiSdk.findBotGoal({ path: { id } }));
      return goal;
    });
  }

  /**
   * The newest of what the bot promised to check back on, in one status when
   * the query names it, and how many it has in that status.
   */
  findFollowUps(id: string, query: BotFollowUpsQuery = {}): Promise<BotFollowUpPage> {
    return callApi(BotsErrors.FETCH_FOLLOW_UPS_FAILED, async (api) => {
      const { data, meta } = await api.body(
        heyApiSdk.findBotFollowUps({ path: { id }, query: { ...query } }),
      );
      return {
        followUps: data.map((row) => ({
          id: row.id,
          target: row.target,
          status: row.status,
          nextCheckAt: row.nextCheckAt ? new Date(row.nextCheckAt) : null,
        })),
        total: meta.total,
      };
    });
  }

  /** The loop set with `/loop`: what it runs, how often, and when next; null when it has none. */
  findLoop(id: string): Promise<BotLoop | null> {
    return callApi(BotsErrors.FETCH_LOOP_FAILED, async (api) => {
      const { loop } = await api.body(heyApiSdk.findBotLoop({ path: { id } }));
      return loop;
    });
  }

  /** A guess at the person's next message, for the composer to offer; null when there is none. */
  findSuggestion(id: string): Promise<string | null> {
    return callApi(BotsErrors.FETCH_SUGGESTION_FAILED, async (api) => {
      const { suggestion } = await api.body(heyApiSdk.findBotSuggestion({ path: { id } }));
      return suggestion;
    });
  }

  /** Stops the bot's loop: no more runs, and one still waiting is cancelled. */
  clearLoop(id: string): Promise<void> {
    return callApi(BotsErrors.CLEAR_LOOP_FAILED, async (api) => {
      await api.result(heyApiSdk.clearBotLoop({ path: { id } }));
    });
  }

  /** The workspace's Google Places calls this month, each kind beside its free calls (`/places-usage`). */
  findPlacesUsage(): Promise<PlacesUsage> {
    return callApi(BotsErrors.FETCH_PLACES_USAGE_FAILED, (api) =>
      api.body(heyApiSdk.findPlacesUsage()),
    );
  }

  /** What the bot's chat has spent (`/usage`): its turns by model, its calls outside them by purpose. */
  findUsage(id: string): Promise<BotUsage> {
    return callApi(BotsErrors.FETCH_USAGE_FAILED, (api) =>
      api.body(heyApiSdk.findBotUsage({ path: { id } })),
    );
  }

  /** Stops the bot's goal: no more continuation turns, and one still waiting is cancelled. */
  clearGoal(id: string): Promise<void> {
    return callApi(BotsErrors.CLEAR_GOAL_FAILED, async (api) => {
      await api.result(heyApiSdk.clearBotGoal({ path: { id } }));
    });
  }

  /** Resumes the bot's paused goal: its next continuation is queued. */
  resumeGoal(id: string): Promise<void> {
    return callApi(BotsErrors.RESUME_GOAL_FAILED, async (api) => {
      await api.result(heyApiSdk.resumeBotGoal({ path: { id } }));
    });
  }

  /** The card the bot waits on, if any: at most one is pending. */
  findPendingApproval(id: string): Promise<BotApprovalEntity | null> {
    return callApi(BotsErrors.FETCH_APPROVALS_FAILED, async (api) => {
      // Bounded: at most one approval is pending at a time, so the first page of one answers
      const { data } = await api.body(
        heyApiSdk.findBotApprovals({ path: { id }, query: { status: 'pending', limit: 1 } }),
      );
      return data[0] ? toApproval(data[0]) : null;
    });
  }

  /**
   * Answers a card with one of the decisions it offers: a yes runs the call
   * the bot asked for (and may stand for its subject or the tool), `deny`
   * runs nothing and the bot is told, with the note, and carries on; `stop`
   * runs nothing and ends the turn.
   */
  decideApproval(
    id: string,
    approvalId: string,
    decision: BotApprovalDecision,
    note?: string,
  ): Promise<BotApprovalEntity> {
    return callApi(BotsErrors.DECIDE_APPROVAL_FAILED, async (api) => {
      const data = await api.body(
        heyApiSdk.decideBotApproval({
          path: { id, approvalId },
          body: { decision, ...(note?.trim() ? { note: note.trim() } : {}) },
        }),
      );
      return toApproval(data);
    });
  }

  /** The card of questions the bot waits on (`ask_user`); `null` when none does. */
  findPendingQuestion(id: string): Promise<BotQuestionCardEntity | null> {
    return callApi(BotsErrors.FETCH_QUESTION_FAILED, async (api) => {
      const data = await api.body(heyApiSdk.findPendingBotQuestion({ path: { id } }));
      return data.question ? toQuestionCard(data.question) : null;
    });
  }

  /** Answers a card of questions, one answer per question; the bot carries on with them. */
  answerQuestion(
    id: string,
    questionId: string,
    answers: readonly BotQuestionAnswer[],
  ): Promise<BotQuestionCardEntity> {
    return callApi(BotsErrors.ANSWER_QUESTION_FAILED, async (api) => {
      const data = await api.body(
        heyApiSdk.answerBotQuestion({
          path: { id, questionId },
          body: { answers: answers.map((answer) => ({ ...answer, picks: [...answer.picks] })) },
        }),
      );
      return toQuestionCard(data);
    });
  }

  /** The form the bot waits on (`ask_form`); `null` when none does. */
  findPendingForm(id: string): Promise<BotFormCardEntity | null> {
    return callApi(BotsErrors.FETCH_FORM_FAILED, async (api) => {
      const data = await api.body(heyApiSdk.findPendingBotForm({ path: { id } }));
      return data.form ? toFormCard(data.form) : null;
    });
  }

  /** Sends a form, a value per field id; the bot carries on with them. */
  submitForm(
    id: string,
    formId: string,
    values: Readonly<BotFormValues>,
  ): Promise<BotFormCardEntity> {
    return callApi(BotsErrors.SUBMIT_FORM_FAILED, async (api) => {
      const data = await api.body(
        heyApiSdk.submitBotForm({ path: { id, formId }, body: { values: { ...values } } }),
      );
      return toFormCard(data);
    });
  }

  /** Declines a form; the bot is told, and not to ask again. */
  dismissForm(id: string, formId: string): Promise<BotFormCardEntity> {
    return callApi(BotsErrors.SUBMIT_FORM_FAILED, async (api) => {
      const data = await api.body(heyApiSdk.dismissBotForm({ path: { id, formId }, body: {} }));
      return toFormCard(data);
    });
  }

  /** Declines a card of questions; the bot is told, and not to ask again. */
  dismissQuestion(id: string, questionId: string): Promise<BotQuestionCardEntity> {
    return callApi(BotsErrors.ANSWER_QUESTION_FAILED, async (api) => {
      const data = await api.body(
        heyApiSdk.dismissBotQuestion({ path: { id, questionId }, body: {} }),
      );
      return toQuestionCard(data);
    });
  }

  /** Your reaction to a message of yours or the bot's: one emoji, or `null` to take it back. */
  react(id: string, messageId: string, emoji: string | null): Promise<BotMessageEntity> {
    return callApi(BotsErrors.REACT_FAILED, async (api) => {
      const data = await api.body(
        heyApiSdk.reactToBotMessage({ path: { id, messageId }, body: { emoji } }),
      );
      return toMessage(data);
    });
  }

  /** The chat, live, not dialled yet: the caller subscribes, then `open()`s it. */
  openStream(id: string): BotStream {
    return new BotStream({
      apiBaseUrl: this.apiBaseUrl,
      botId: id,
      sourceFactory: this.sourceFactory,
    });
  }

  /**
   * One page of the bots in the Employees order, narrowed to names holding
   * `q` (as the API matches it). The first page without `page`.
   */
  findPage(filter: BotListFilter = {}): Promise<BotListPage<BotEntity>> {
    return callApi(BotsErrors.FETCH_LIST_FAILED, async (api) => {
      const data = await api.body(heyApiSdk.findBots({ query: botListQueryOf(filter) }), (body) =>
        Array.isArray(body.data),
      );
      return pageOf(data.data.map(toBot), data.meta);
    });
  }

  /**
   * Every bot of the workspace in the Employees order, page after page at the
   * largest page the API allows, up to {@link WALK_PAGES_MAX} pages: what the
   * sidebar draws and a row names a bot from. The first page failing is the
   * read failing; a later one, or reaching the bound, keeps what was read and
   * says it stopped short.
   */
  findEvery(): Promise<BotListWalk<BotEntity>> {
    return walkPages({
      readPage: (page?: number) => this.findPage({ page, limit: PAGINATION.MAX_LIMIT }),
      maxPages: WALK_PAGES_MAX,
      stoppedShort: BotsErrors.LIST_STOPPED_SHORT,
      // A reorder between two pages can push a bot onto the next: it is listed once.
      keyOf: (bot) => bot.id,
    });
  }

  findById(id: string): Promise<BotEntity> {
    return callApi(BotsErrors.FETCH_FAILED, async (api) => {
      const data = await api.body(heyApiSdk.findBot({ path: { id } }));
      return toBot(data);
    });
  }

  /**
   * A blank bot: a free first name (a physicist's, at random: "Feynman", "Curie"…), ungrouped, on
   * the workspace's default provider, shown in `sections` beside Employees.
   */
  create(sections?: BotSection[]): Promise<BotEntity> {
    return callApi(BotsErrors.SAVE_FAILED, async (api) => {
      const data = await api.body(heyApiSdk.createBot({ body: { sections } }));
      return toBot(data);
    });
  }

  /**
   * A copy of the bot, right after it, set up as it is (its documents, skills, engine,
   * level and host) with none of its chat or memory, its name numbered ("Feynman 2").
   */
  duplicate(id: string): Promise<BotEntity> {
    return callApi(BotsErrors.SAVE_FAILED, async (api) => {
      const data = await api.body(heyApiSdk.duplicateBot({ path: { id } }));
      return toBot(data);
    });
  }

  update(id: string, input: UpdateBotInput): Promise<BotEntity> {
    return callApi(BotsErrors.SAVE_FAILED, async (api) => {
      const data = await api.body(heyApiSdk.updateBot({ path: { id }, body: input }));
      return toBot(data);
    });
  }

  remove(id: string): Promise<void> {
    return callApi(BotsErrors.DELETE_FAILED, async (api) => {
      await api.result(heyApiSdk.deleteBot({ path: { id } }));
    });
  }

  /** One page of the sidebar's groups, in their order, narrowed to names holding `q`. */
  findGroupPage(filter: BotListFilter = {}): Promise<BotListPage<BotGroupEntity>> {
    return callApi(BotsErrors.FETCH_GROUPS_FAILED, async (api) => {
      const data = await api.body(
        heyApiSdk.findBotGroups({ query: botListQueryOf(filter) }),
        (body) => Array.isArray(body.data),
      );
      return pageOf(data.data.map(toGroup), data.meta);
    });
  }

  /** Every group of the sidebar, walked as {@link findEvery} walks the bots. */
  findEveryGroup(): Promise<BotListWalk<BotGroupEntity>> {
    return walkPages({
      readPage: (page?: number) => this.findGroupPage({ page, limit: PAGINATION.MAX_LIMIT }),
      maxPages: WALK_PAGES_MAX,
      stoppedShort: BotsErrors.GROUPS_STOPPED_SHORT,
      keyOf: (group) => group.id,
    });
  }

  createGroup(name: string): Promise<BotGroupEntity> {
    return callApi(BotsErrors.SAVE_GROUP_FAILED, async (api) => {
      const data = await api.body(heyApiSdk.createBotGroup({ body: { name } }));
      return toGroup(data);
    });
  }

  renameGroup(id: string, name: string): Promise<BotGroupEntity> {
    return callApi(BotsErrors.SAVE_GROUP_FAILED, async (api) => {
      const data = await api.body(heyApiSdk.updateBotGroup({ path: { id }, body: { name } }));
      return toGroup(data);
    });
  }

  /** Places the group at `position` among the groups; the API closes the others up around it. */
  moveGroup(id: string, position: number): Promise<BotGroupEntity> {
    return callApi(BotsErrors.SAVE_GROUP_FAILED, async (api) => {
      const data = await api.body(heyApiSdk.updateBotGroup({ path: { id }, body: { position } }));
      return toGroup(data);
    });
  }

  /** Its bots stay, ungrouped. */
  removeGroup(id: string): Promise<void> {
    return callApi(BotsErrors.DELETE_GROUP_FAILED, async (api) => {
      await api.result(heyApiSdk.deleteBotGroup({ path: { id } }));
    });
  }

  /** Both documents, soul first. */
  findDocuments(id: string): Promise<BotDocumentEntity[]> {
    return callApi(BotsErrors.FETCH_DOCUMENTS_FAILED, async (api) => {
      const data = await api.body(heyApiSdk.findBotDocuments({ path: { id } }));
      return data.map(toDocument);
    });
  }

  /**
   * A new revision over `baseRevision`. A save over a newer one is refused
   * with `BOTS_006`, carrying the revision it is at
   * ({@link documentConflictRevision}).
   */
  saveDocument(
    id: string,
    name: BotDocumentName,
    input: SaveBotDocumentInput,
  ): Promise<BotDocumentEntity> {
    return callApi(BotsErrors.SAVE_DOCUMENT_FAILED, async (api) => {
      const data = await api.body(heyApiSdk.updateBotDocument({ path: { id, name }, body: input }));
      return toDocument(data);
    });
  }

  /**
   * One page of a document's history, newest first: the first without a
   * cursor, then the one after the page whose `nextCursor` is passed.
   */
  findRevisions(id: string, name: BotDocumentName, cursor?: string): Promise<BotRevisionPage> {
    return callApi(BotsErrors.FETCH_REVISIONS_FAILED, async (api) => {
      const { data, meta } = await api.body(
        heyApiSdk.findBotDocumentRevisions({ path: { id, name }, query: cursor ? { cursor } : {} }),
      );
      return { revisions: data.map(toRevision), nextCursor: meta.nextCursor ?? null };
    });
  }

  /** Writes that revision's content as the next revision; nothing in the history is lost. */
  revert(id: string, name: BotDocumentName, revision: number): Promise<BotDocumentEntity> {
    return callApi(BotsErrors.REVERT_FAILED, async (api) => {
      const data = await api.body(heyApiSdk.revertBotDocument({ path: { id, name, revision } }));
      return toDocument(data);
    });
  }

  /**
   * One page of a bot's routines: oldest first, or (`next`) only the ones
   * with a run coming or paused, the soonest run first.
   */
  findRoutines(
    id: string,
    page: { page?: number; limit?: number; order?: BotRoutineOrder } = {},
  ): Promise<ListPageOf<BotRoutineEntity>> {
    return callApi(BotsErrors.FETCH_ROUTINES_FAILED, async (api) => {
      const data = await api.body(heyApiSdk.findBotRoutines({ path: { id }, query: page }));
      return {
        items: data.data.map(toRoutine),
        total: data.meta.total,
        page: data.meta.page,
        limit: data.meta.limit,
        pages: data.meta.totalPages,
      };
    });
  }

  /** One page of every bot's routines in the workspace, oldest first, for `/automations`. */
  findAllRoutines(filter: RoutinesFilter = {}): Promise<RoutinePage> {
    return callApi(BotsErrors.FETCH_ROUTINES_FAILED, async (api) => {
      const data = await api.body(
        heyApiSdk.findRoutines({
          query: {
            ...(filter.botId ? { botId: filter.botId } : {}),
            ...(filter.status && filter.status !== 'all' ? { status: filter.status } : {}),
            ...(filter.trigger ? { trigger: filter.trigger } : {}),
            ...(filter.q ? { q: filter.q } : {}),
            ...(filter.page ? { page: filter.page } : {}),
            ...(filter.limit ? { limit: filter.limit } : {}),
          },
        }),
      );
      return {
        items: data.data.map(toRoutine),
        total: data.meta.total,
        page: data.meta.page,
        limit: data.meta.limit,
        pages: data.meta.totalPages,
        counts: data.counts,
        facets: data.facets,
      };
    });
  }

  /** The tab's switch: off pauses the routine's triggers, on resumes them from now. */
  setRoutineEnabled(id: string, routineId: string, enabled: boolean): Promise<void> {
    return callApi(BotsErrors.SAVE_ROUTINE_FAILED, async (api) => {
      await api.result(heyApiSdk.updateBotRoutine({ path: { id, routineId }, body: { enabled } }));
    });
  }

  /**
   * The tab's Edit dialog: the name or prompt that changed, the prompt as the
   * routine's next revision. A field left out stays as it is.
   */
  updateRoutine(
    id: string,
    routineId: string,
    changes: { name?: string; prompt?: string },
  ): Promise<void> {
    return callApi(BotsErrors.SAVE_ROUTINE_FAILED, async (api) => {
      await api.result(heyApiSdk.updateBotRoutine({ path: { id, routineId }, body: changes }));
    });
  }

  /** Run now: one run, paused or not. */
  runRoutine(id: string, routineId: string, idempotencyKey: string): Promise<void> {
    return callApi(BotsErrors.RUN_ROUTINE_FAILED, async (api) => {
      await api.result(
        heyApiSdk.runBotRoutine({
          path: { id, routineId },
          headers: { 'Idempotency-Key': idempotencyKey },
        }),
      );
    });
  }

  /** A new URL for a routine's webhook; the old one stops working. Its URL and secret are only in this answer. */
  issueRoutineWebhook(
    id: string,
    routineId: string,
    signed: boolean,
  ): Promise<IssuedBotRoutineWebhook> {
    return callApi(BotsErrors.ISSUE_ROUTINE_WEBHOOK_FAILED, async (api) => {
      const data = await api.body(
        heyApiSdk.issueRoutineWebhook({ path: { id, routineId }, body: { signed } }),
      );
      return {
        ...toRoutineWebhook(data),
        url: data.url,
        signingSecret: data.signingSecret ?? null,
      };
    });
  }

  revokeRoutineWebhook(id: string, routineId: string): Promise<void> {
    return callApi(BotsErrors.REVOKE_ROUTINE_WEBHOOK_FAILED, async (api) => {
      await api.result(heyApiSdk.revokeRoutineWebhook({ path: { id, routineId } }));
    });
  }

  deleteRoutine(id: string, routineId: string): Promise<void> {
    return callApi(BotsErrors.DELETE_ROUTINE_FAILED, async (api) => {
      await api.result(heyApiSdk.deleteBotRoutine({ path: { id, routineId } }));
    });
  }

  findMemory(id: string): Promise<BotMemoryFactEntity[]> {
    return callApi(BotsErrors.FETCH_MEMORY_FAILED, async (api) => {
      const data = await readEvery(api, (query) =>
        heyApiSdk.findBotMemoryPage({ path: { id }, query }),
      );
      return data.map(toFact);
    });
  }

  addFact(id: string, content: string): Promise<BotMemoryFactEntity> {
    return callApi(BotsErrors.SAVE_FACT_FAILED, async (api) => {
      const data = await api.body(
        heyApiSdk.createBotMemoryFact({ path: { id }, body: { content } }),
      );
      return toFact(data);
    });
  }

  updateFact(id: string, factId: string, change: UpdateBotFactInput): Promise<BotMemoryFactEntity> {
    return callApi(BotsErrors.SAVE_FACT_FAILED, async (api) => {
      const data = await api.body(
        heyApiSdk.updateBotMemoryFact({ path: { id, factId }, body: change }),
      );
      return toFact(data);
    });
  }

  removeFact(id: string, factId: string): Promise<void> {
    return callApi(BotsErrors.DELETE_FACT_FAILED, async (api) => {
      await api.result(heyApiSdk.deleteBotMemoryFact({ path: { id, factId } }));
    });
  }

  /** Settings → Memory, About you: what the reader wrote about themselves. */
  findPersonAbout(): Promise<PersonAbout> {
    return callApi(BotsErrors.FETCH_PERSON_MEMORY_FAILED, async (api) =>
      toPersonAbout(await api.body(heyApiSdk.findPersonAbout())),
    );
  }

  /**
   * Settings → Memory, What your bots learned: one page of the facts about
   * the reader, newest first: the first, or the one after `cursor`.
   */
  findPersonFacts(cursor?: string): Promise<PersonFactPage> {
    return callApi(BotsErrors.FETCH_PERSON_MEMORY_FAILED, async (api) =>
      toPersonFactPage(
        await api.body(heyApiSdk.findPersonFacts({ query: cursor ? { cursor } : {} })),
      ),
    );
  }

  /** Writes what the reader says about themselves; their bots read it every turn. */
  saveAbout(about: string): Promise<PersonAbout> {
    return callApi(BotsErrors.SAVE_PERSON_ABOUT_FAILED, async (api) =>
      toPersonAbout(await api.body(heyApiSdk.updatePersonAbout({ body: { about } }))),
    );
  }

  clearMemory(id: string): Promise<void> {
    return callApi(BotsErrors.CLEAR_MEMORY_FAILED, async (api) => {
      await api.result(heyApiSdk.clearBotMemory({ path: { id } }));
    });
  }

  /** The bot's latest dream of its memory (null before its first), and whether one is under way. */
  findDream(id: string): Promise<BotMemoryDreamState> {
    return callApi(BotsErrors.FETCH_DREAM_FAILED, (api) =>
      api.body(heyApiSdk.findBotMemoryDream({ path: { id } })),
    );
  }

  /** Has the bot tidy its memory now; the chat says when it is done. */
  requestDream(id: string): Promise<void> {
    return callApi(BotsErrors.REQUEST_DREAM_FAILED, async (api) => {
      await api.result(heyApiSdk.requestBotMemoryDream({ path: { id } }));
    });
  }

  /** Puts back the facts the latest dream replaced. */
  undoDream(id: string): Promise<void> {
    return callApi(BotsErrors.UNDO_DREAM_FAILED, async (api) => {
      await api.result(heyApiSdk.undoBotMemoryDream({ path: { id } }));
    });
  }

  /** What the bot keeps in its home and its jobs, asked of its home host now. */
  findComputer(id: string): Promise<BotComputerResponse> {
    return callApi(BotsErrors.FETCH_COMPUTER_FAILED, (api) =>
      api.body(heyApiSdk.findBotComputer({ path: { id } })),
    );
  }

  /** One file of the bot's home, from its start, or one job's log, from its end. */
  findComputerFile(id: string, target: BotComputerTarget): Promise<BotComputerFileResponse> {
    return callApi(BotsErrors.FETCH_COMPUTER_FILE_FAILED, (api) =>
      api.body(
        target.kind === 'file'
          ? heyApiSdk.findBotComputerFile({ path: { id }, query: { path: target.path } })
          : heyApiSdk.findBotJobLog({ path: { id, jobId: target.jobId } }),
      ),
    );
  }

  findSkills(id: string): Promise<BotSkillEntity[]> {
    return callApi(BotsErrors.FETCH_SKILLS_FAILED, async (api) => {
      const data = await api.body(heyApiSdk.findBotSkills({ path: { id } }));
      return data.map(toSkill);
    });
  }

  addSkill(id: string, skill: CreateBotSkillInput): Promise<BotSkillEntity> {
    return callApi(BotsErrors.SAVE_SKILL_FAILED, async (api) => {
      const data = await api.body(heyApiSdk.createBotSkill({ path: { id }, body: skill }));
      return toSkill(data);
    });
  }

  updateSkill(id: string, skillId: string, change: UpdateBotSkillInput): Promise<BotSkillEntity> {
    return callApi(BotsErrors.SAVE_SKILL_FAILED, async (api) => {
      const data = await api.body(
        heyApiSdk.updateBotSkill({ path: { id, skillId }, body: change }),
      );
      return toSkill(data);
    });
  }

  removeSkill(id: string, skillId: string): Promise<void> {
    return callApi(BotsErrors.DELETE_SKILL_FAILED, async (api) => {
      await api.result(heyApiSdk.deleteBotSkill({ path: { id, skillId } }));
    });
  }

  findPermissions(id: string): Promise<BotPermissionsEntity> {
    return callApi(BotsErrors.FETCH_PERMISSIONS_FAILED, async (api) => {
      const data = await api.body(heyApiSdk.findBotPermissions({ path: { id } }));
      return toPermissions(data);
    });
  }

  /** One tool's Allow, Ask or Off; `default` follows the preset again. */
  setToolDecision(
    id: string,
    tool: string,
    decision: BotToolDecision | 'default',
  ): Promise<BotPermissionsEntity> {
    return callApi(BotsErrors.SAVE_PERMISSION_FAILED, async (api) => {
      const data = await api.body(
        heyApiSdk.setBotToolDecision({ path: { id, tool }, body: { decision } }),
      );
      return toPermissions(data);
    });
  }

  addPermissionRule(
    id: string,
    effect: BotPermissionRuleEffect,
    text: string,
  ): Promise<BotPermissionsEntity> {
    return callApi(BotsErrors.SAVE_PERMISSION_FAILED, async (api) => {
      const data = await api.body(
        heyApiSdk.createBotPermissionRule({ path: { id }, body: { effect, text } }),
      );
      return toPermissions(data);
    });
  }

  removePermissionRule(id: string, ruleId: string): Promise<void> {
    return callApi(BotsErrors.SAVE_PERMISSION_FAILED, async (api) => {
      await api.result(heyApiSdk.deleteBotPermissionRule({ path: { id, ruleId } }));
    });
  }

  removeToolGrant(id: string, grantId: string): Promise<void> {
    return callApi(BotsErrors.SAVE_PERMISSION_FAILED, async (api) => {
      await api.result(heyApiSdk.deleteBotToolGrant({ path: { id, grantId } }));
    });
  }

  findModelProviders(): Promise<ModelProviderEntity[]> {
    return callApi(BotsErrors.FETCH_PROVIDERS_FAILED, async (api) => {
      const data = await api.body(heyApiSdk.findModelProviderCredentials());
      return data.map(toProvider);
    });
  }

  /** Stores the workspace's key for `provider`, replacing the one there. The key is never read back. */
  putModelProviderKey(provider: ModelProvider, apiKey: string): Promise<void> {
    return callApi(BotsErrors.SAVE_PROVIDER_KEY_FAILED, async (api) => {
      await api.result(
        heyApiSdk.putModelProviderCredential({ path: { provider }, body: { apiKey } }),
      );
    });
  }

  /** Makes `provider`, which must have a key, the one new bots start on. */
  setDefaultModelProvider(provider: BotProvider): Promise<void> {
    return callApi(BotsErrors.SET_DEFAULT_PROVIDER_FAILED, async (api) => {
      await api.result(heyApiSdk.setDefaultModelProvider({ path: { provider } }));
    });
  }

  /** What the workspace's session titles and pull request briefs run on, and what it can choose from. */
  findUtilityModel(): Promise<UtilityModelSettingsDto> {
    return callApi(BotsErrors.FETCH_UTILITY_MODEL_FAILED, async (api) => {
      const data = await api.body(heyApiSdk.findUtilityModel());
      return {
        provider: data.provider,
        model: data.model,
        available: data.available,
        server: data.server,
      };
    });
  }

  /** Replaces the workspace's utility model choice whole. */
  updateUtilityModel(settings: UtilityModelSettings): Promise<void> {
    return callApi(BotsErrors.SAVE_UTILITY_MODEL_FAILED, async (api) => {
      await api.result(heyApiSdk.updateUtilityModel({ body: settings }));
    });
  }

  /** Stores another key for `provider`, after the ones there; calls move to it when those run out of credit. */
  addModelProviderKey(provider: ModelProvider, apiKey: string): Promise<void> {
    return callApi(BotsErrors.SAVE_PROVIDER_KEY_FAILED, async (api) => {
      await api.result(heyApiSdk.addModelProviderKey({ path: { provider }, body: { apiKey } }));
    });
  }

  /** Replaces one of `provider`'s keys in its place. */
  replaceModelProviderKey(provider: ModelProvider, keyId: string, apiKey: string): Promise<void> {
    return callApi(BotsErrors.SAVE_PROVIDER_KEY_FAILED, async (api) => {
      await api.result(
        heyApiSdk.replaceModelProviderKey({ path: { provider, keyId }, body: { apiKey } }),
      );
    });
  }

  /** Forgets one of `provider`'s keys; the others stay. */
  removeModelProviderKeyById(provider: ModelProvider, keyId: string): Promise<void> {
    return callApi(BotsErrors.DELETE_PROVIDER_KEY_FAILED, async (api) => {
      await api.result(heyApiSdk.deleteModelProviderKey({ path: { provider, keyId } }));
    });
  }

  removeModelProviderKey(provider: ModelProvider): Promise<void> {
    return callApi(BotsErrors.DELETE_PROVIDER_KEY_FAILED, async (api) => {
      await api.result(heyApiSdk.deleteModelProviderCredential({ path: { provider } }));
    });
  }

  /** Asks ChatGPT for a device code for the workspace's sign-in. Nothing is stored yet. */
  startChatgptLogin(): Promise<ChatgptLoginEntity> {
    return callApi(BotsErrors.START_CHATGPT_LOGIN_FAILED, async (api) => {
      const data = await api.body(heyApiSdk.startChatgptLogin());
      return toChatgptLogin(data);
    });
  }

  /** One poll of a sign-in: `connected` once the person approved it and the API stored it. */
  pollChatgptLogin(flowId: string): Promise<Exclude<ChatgptLoginState, 'expired'>> {
    return callApi(BotsErrors.POLL_CHATGPT_LOGIN_FAILED, async (api) => {
      const data = await api.body(heyApiSdk.pollChatgptLogin({ body: { flowId } }));
      return data.status;
    });
  }
}
