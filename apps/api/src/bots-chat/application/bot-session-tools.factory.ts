import { Injectable } from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import { expandScopes, FIELD_BOUNDS, fitsPromptBound, type Scope } from '@oppenheimer/shared';
import { SESSION_EFFORTS, SESSION_PERMISSIONS } from '@oppenheimer/shared/agents';
import { z } from 'zod/v4';
import { FindHostQuery } from '../../hosts/queries/find-host/find-host.query';
import type { ProjectEntity } from '../../projects/domain/project.entity';
import { FindProjectQuery } from '../../projects/queries/find-project/find-project.query';
import { AnswerSessionDecisionCommand } from '../../sessions/commands/answer-session-decision/answer-session-decision.command';
import { CloseSessionCommand } from '../../sessions/commands/close-session/close-session.command';
import { CreateSessionCommand } from '../../sessions/commands/create-session/create-session.command';
import { RestartSessionCommand } from '../../sessions/commands/restart-session/restart-session.command';
import { SendSessionPromptCommand } from '../../sessions/commands/send-session-prompt/send-session-prompt.command';
import { StartCloudSessionCommand } from '../../sessions/commands/start-cloud-session/start-cloud-session.command';
import { StopSessionCommand } from '../../sessions/commands/stop-session/stop-session.command';
import type { SessionCommandResult } from '../../sessions/domain/session-command.types';
import type { WorkSessionEntity } from '../../sessions/domain/work-session.entity';
import { FindSessionQuery } from '../../sessions/queries/find-session/find-session.query';
import { LinkTaskSessionCommand } from '../../tasks/commands/link-task-session/link-task-session.command';
import type { TaskEntity } from '../../tasks/domain/task.entity';
import { FindTaskQuery } from '../../tasks/queries/find-task/find-task.query';
import { botActor } from '../bot-plan-tool.mapper';
import {
  closeSummary,
  decisionAnswerOf,
  decisionAnswerSummary,
  planSession,
  promptSummary,
  readAfterHint,
  type SessionActionVerb,
  type StartSessionInput,
  sentTurnOf,
  sessionActionAnswer,
  sessionHostId,
  sessionLaunchRefusal,
  sessionPlaceRefusal,
  sessionSummary,
} from '../bot-session-tool.mapper';
import { BOT_APPROVAL_SUMMARY_MAX } from '../domain/bot-approval.entity';
import { promptText } from '../domain/bot-prompt-text.policy';
import { answerNeedsPerson, SESSION_UNBLOCK_RULE } from '../domain/bot-session-decision.policy';
import { modelChoicesByAgent } from '../domain/bot-session-launch.policy';
import { botSessionRefusal } from '../domain/bot-session-ownership.policy';
import { idempotencyKeyOf } from '../domain/bot-tool-idempotency.policy';
import {
  CLOUD_SESSION_AGENTS,
  CLOUD_SESSION_PERMISSIONS,
  CLOUD_SESSIONS_MAX,
  CLOUD_SESSIONS_MIN,
  CLOUD_SESSIONS_WAIT_MAX_SECONDS,
  type CloudSessionPlan,
  type CloudSessionsItem,
  cloudBatchAnswer,
  cloudBatchFailedLine,
  cloudBatchLine,
  cloudBatchNotReachedLine,
  cloudCreatedAnswer,
  cloudFieldRefusal,
  cloudSessionHostId,
  cloudSessionSummary,
  cloudSessionsItemLabel,
  cloudSessionsSummary,
  cloudStartAnswer,
  planCloudSession,
  SESSION_START_AGENTS,
  SESSION_START_PLACES,
  type StartCloudSessionInput,
  sessionStartFormOf,
  sessionStartOf,
  sessionStartPlaceOf,
} from './bot-cloud-session.policy';
import { BotSessionLinkResolver } from './bot-session-link.resolver';
import { BotSessionWaitResolver } from './bot-session-wait.resolver';
import { BotSessionWatchResolver } from './bot-session-watch.resolver';
import {
  type BotToolArea,
  type BotToolCallContext,
  type BotToolDefinition,
  BotToolRefusal,
  defineBotTool,
  describeToolFailure,
} from './bot-tool.factory';

/** How long `sessions_start` waits for a cloud session's id: the runner's own start limit. */
const CLOUD_START_WAIT_MAX_SECONDS = 120;
/** What `sessions_start` waits for a cloud session's id when the call names no wait. */
const CLOUD_START_WAIT_DEFAULT_SECONDS = 60;
/** What linking a session to a task needs, as `PUT /tasks/:id/sessions/:sessionId` does. */
const TASK_LINK_SCOPE: Scope = 'tasks:write';

/**
 * One cloud session as an entry of a `sessions_start` batch takes it: the
 * fields a single cloud start takes, so a batch launches exactly what single
 * starts would, as `start_cloud_sessions`' entries did.
 */
function cloudSessionFields() {
  return {
    task: z
      .string()
      .trim()
      .min(FIELD_BOUNDS.prompt.min)
      .max(FIELD_BOUNDS.prompt.maxBytes)
      .refine(fitsPromptBound, {
        message: promptText('sessions/tools.sessions-start-task-message', {
          maxBytes: String(FIELD_BOUNDS.prompt.maxBytes),
        }),
      })
      .describe(
        promptText('sessions/tools.sessions-start-task', {
          maxBytes: String(FIELD_BOUNDS.prompt.maxBytes),
        }),
      ),
    project_id: z.uuid().describe(promptText('sessions/tools.sessions-start-batch-project-id')),
    repository: z
      .string()
      .max(200)
      .optional()
      .describe(promptText('sessions/tools.sessions-start-repository')),
    agent: z
      .enum(CLOUD_SESSION_AGENTS)
      .optional()
      .describe(promptText('sessions/tools.sessions-start-batch-agent')),
    host_id: z.uuid().optional().describe(promptText('sessions/tools.sessions-start-host-id')),
    codex_environment: z
      .string()
      .trim()
      .min(1)
      .max(200)
      .optional()
      .describe(promptText('sessions/tools.sessions-start-codex-environment')),
    model: z
      .string()
      .trim()
      .min(1)
      .max(128)
      .optional()
      .describe(
        promptText('sessions/tools.sessions-start-model', {
          modelChoicesByAgent: modelChoicesByAgent(),
        }),
      ),
    effort: z
      .enum(SESSION_EFFORTS)
      .optional()
      .describe(promptText('sessions/tools.sessions-start-effort')),
    permission: z
      .enum(CLOUD_SESSION_PERMISSIONS)
      .optional()
      .describe(promptText('sessions/tools.sessions-start-permission')),
    base_branch: z
      .string()
      .trim()
      .min(1)
      .max(255)
      .optional()
      .describe(promptText('sessions/tools.sessions-start-base-branch')),
    name: z
      .string()
      .min(1)
      .max(80)
      .optional()
      .describe(promptText('sessions/tools.sessions-start-name')),
    hidden: z.boolean().optional().describe(promptText('sessions/tools.hidden-session')),
  };
}

/**
 * Sessions, the writes: start a coding agent on a host
 * with a task, or in a vendor's cloud (Claude Code's or Codex's from a host,
 * Cursor's on the owner's key), give a running one on a host a follow-up prompt or answer what it asks (a cloud one is watch-only),
 * stop one, or close one it started. Each reaches outside Oppenheimer (they run things on the
 * owner's machine), so under Auto they ask first, and each says on
 * the card what it will do, by name. A bot's session is the owner's, started
 * in their scope, marked `bot`; a prompt it sends is logged as the bot's.
 */
@Injectable()
export class BotSessionToolsFactory implements BotToolArea {
  /** Where Settings → Permissions lists these tools. */
  readonly group = 'sessions' as const;

  constructor(
    private readonly queryBus: QueryBus,
    private readonly commandBus: CommandBus,
    private readonly watches: BotSessionWatchResolver,
    private readonly waits: BotSessionWaitResolver,
    private readonly links: BotSessionLinkResolver,
  ) {}

  definitions(): readonly BotToolDefinition[] {
    return [
      this.startSession(),
      this.sendToSession(),
      this.answerSession(),
      this.stopSession(),
      this.restartSession(),
      this.closeSession(),
    ];
  }

  /**
   * One start for every session a bot starts: in a vendor's cloud (the
   * default for a repository) or on a host (a folder, an agent or a
   * permission only a host runs, or `where: host`), or several cloud sessions
   * on one card (`sessions`, as `start_cloud_sessions` was). A cloud start
   * goes through the sessions' own create with `cloud` (Claude Code's or
   * Codex's, from a host) or `StartCloudSessionCommand` (Cursor's, on the
   * owner's key); a host start through `CreateSessionCommand`. Its card
   * stores where it runs (`where`), which keeps its permission apart per
   * place (`BOT_TOOL_PLACES`). `task_id` links the session to a plan task
   * once it exists, as the console's Link session does, only for a turn
   * whose credential may write tasks.
   */
  private startSession(): BotToolDefinition {
    const bounds = { min: String(CLOUD_SESSIONS_MIN), max: String(CLOUD_SESSIONS_MAX) };
    return defineBotTool({
      name: 'sessions_start',
      scope: 'sessions:write',
      asks: true,
      // A session at full access runs with every check off: the owner says yes
      // to that session alone, whatever they allowed sessions_start before.
      escalates: (input) => input.permission === 'full',
      subject: async (input, context) => {
        const projects = new Set(
          input.sessions
            ? input.sessions.map((each) => each.project_id)
            : input.project_id
              ? [input.project_id]
              : [],
        );
        const [projectId] = projects;
        if (projects.size !== 1 || projectId === undefined) return null;
        const project = await this.project(context, projectId).catch(() => null);
        return { kind: 'project', key: projectId, label: project?.name ?? `project ${projectId}` };
      },
      description: promptText('sessions/tools.sessions-start', {
        maxBytes: String(FIELD_BOUNDS.prompt.maxBytes),
        ...bounds,
      }),
      input: z.object({
        // The session's first prompt, held to the same rule here so a task
        // too long is the tool's own error, before any card is raised. Only
        // the message is the tool's: it is written for the model.
        task: z
          .string()
          .trim()
          .min(FIELD_BOUNDS.prompt.min)
          .max(FIELD_BOUNDS.prompt.maxBytes)
          .refine(fitsPromptBound, {
            message: promptText('sessions/tools.sessions-start-task-message', {
              maxBytes: String(FIELD_BOUNDS.prompt.maxBytes),
            }),
          })
          .optional()
          .describe(
            promptText('sessions/tools.sessions-start-task', {
              maxBytes: String(FIELD_BOUNDS.prompt.maxBytes),
            }),
          ),
        sessions: z
          .array(z.object(cloudSessionFields()))
          .min(CLOUD_SESSIONS_MIN)
          .max(CLOUD_SESSIONS_MAX)
          .optional()
          .describe(promptText('sessions/tools.sessions-start-sessions', bounds)),
        where: z
          .enum(SESSION_START_PLACES)
          .optional()
          .describe(promptText('sessions/tools.sessions-start-where')),
        project_id: z
          .uuid()
          .optional()
          .describe(promptText('sessions/tools.sessions-start-project-id')),
        repository: z
          .string()
          .max(200)
          .optional()
          .describe(promptText('sessions/tools.sessions-start-repository')),
        folder: z
          .string()
          .max(1_024)
          .optional()
          .describe(promptText('sessions/tools.sessions-start-folder')),
        host_id: z.uuid().optional().describe(promptText('sessions/tools.sessions-start-host-id')),
        agent: z
          .enum(SESSION_START_AGENTS)
          .optional()
          .describe(promptText('sessions/tools.sessions-start-agent')),
        model: z
          .string()
          .trim()
          .min(1)
          .max(128)
          .optional()
          .describe(
            promptText('sessions/tools.sessions-start-model', {
              modelChoicesByAgent: modelChoicesByAgent(),
            }),
          ),
        effort: z
          .enum(SESSION_EFFORTS)
          .optional()
          .describe(promptText('sessions/tools.sessions-start-effort')),
        permission: z
          .enum(SESSION_PERMISSIONS)
          .optional()
          .describe(promptText('sessions/tools.sessions-start-permission')),
        base_branch: z
          .string()
          .trim()
          .min(1)
          .max(255)
          .optional()
          .describe(promptText('sessions/tools.sessions-start-base-branch')),
        codex_environment: z
          .string()
          .trim()
          .min(1)
          .max(200)
          .optional()
          .describe(promptText('sessions/tools.sessions-start-codex-environment')),
        name: z
          .string()
          .min(1)
          .max(80)
          .optional()
          .describe(promptText('sessions/tools.sessions-start-name')),
        task_id: z.uuid().optional().describe(promptText('sessions/tools.sessions-start-task-id')),
        hidden: z.boolean().optional().describe(promptText('sessions/tools.hidden-session')),
        watch: z.boolean().optional().describe(promptText('sessions/tools.sessions-start-watch')),
        wait_seconds: z
          .number()
          .int()
          .min(0)
          .max(CLOUD_START_WAIT_MAX_SECONDS)
          .optional()
          .describe(
            promptText('sessions/tools.sessions-start-wait-seconds', {
              waitDefault: String(CLOUD_START_WAIT_DEFAULT_SECONDS),
              waitMax: String(CLOUD_START_WAIT_MAX_SECONDS),
              batchWaitMax: String(CLOUD_SESSIONS_WAIT_MAX_SECONDS),
            }),
          ),
      }),
      // The card stores where the call runs, so its permission is the place's
      // (`BOT_TOOL_PLACES`) and a yes that stands covers that place only.
      normalize: (input) => {
        const place = sessionStartPlaceOf(input);
        if ('refusal' in place) throw new BotToolRefusal(place.refusal);
        return { ...input, where: place.where };
      },
      summarize: async (input, context) => {
        const form = sessionStartFormOf(input);
        if ('refusal' in form) throw new BotToolRefusal(form.refusal);
        if (form.form === 'batch') {
          const planned = await this.planCloudBatch(form.entries, context);
          const items: CloudSessionsItem[] = await Promise.all(
            planned.map(async ({ input: entry, project, plan }) => ({
              input: entry,
              project,
              hostName: plan.kind === 'host' ? await this.hostName(context, plan.hostId) : null,
            })),
          );
          return cloudSessionsSummary(items, BOT_APPROVAL_SUMMARY_MAX);
        }
        const start = sessionStartOf(form.input);
        if ('refusal' in start) throw new BotToolRefusal(start.refusal);
        // A task to link that the turn may not write, or the owner cannot read, is refused before the card.
        if (input.task_id) {
          const taskId = input.task_id;
          const unlinkable = taskLinkRefusal(context);
          if (unlinkable) throw new BotToolRefusal(unlinkable);
          await this.task(context, taskId).catch((error: unknown) => {
            throw new BotToolRefusal(
              promptText('sessions/tools.sessions-start-task-unreadable', {
                taskId,
                reason: describeToolFailure(error),
              }),
            );
          });
        }
        if (start.where === 'host') {
          // A call that names nowhere to work is refused here, in the turn that made it,
          // rather than on a card the owner approves only to see it fail.
          const unplaced = sessionPlaceRefusal(start.input);
          if (unplaced) throw new BotToolRefusal(unplaced);
          // A project the owner cannot read still gets a card, naming it by id: the call says why.
          const project = start.input.project_id
            ? await this.project(context, start.input.project_id).catch(() => null)
            : null;
          // A launch the agent does not take is refused here, before it interrupts the owner with a card.
          const refusal = sessionLaunchRefusal(start.input, project);
          if (refusal) throw new BotToolRefusal(refusal);
          const hostId = sessionHostId(start.input, project, context.homeHostId);
          const host = hostId ? await this.hostName(context, hostId) : null;
          return sessionSummary(start.input, project, host);
        }
        const project = await this.project(context, start.input.project_id).catch(() => null);
        // A call that cannot start is refused here, before it interrupts the owner with a card.
        const plan = project ? planCloudSession(start.input, project, context.homeHostId) : null;
        const refusal = plan && 'refusal' in plan ? plan.refusal : cloudFieldRefusal(start.input);
        if (refusal) throw new BotToolRefusal(refusal);
        const hostId = cloudSessionHostId(start.input, project, context.homeHostId);
        const host = hostId ? await this.hostName(context, hostId) : null;
        return cloudSessionSummary(start.input, project, host);
      },
      run: async (input, context, signal) => {
        const form = sessionStartFormOf(input);
        if ('refusal' in form) throw new BotToolRefusal(form.refusal);
        if (form.form === 'batch') {
          return this.startCloudBatch(form.entries, input, context, signal);
        }
        const start = sessionStartOf(form.input);
        if ('refusal' in start) throw new BotToolRefusal(start.refusal);
        // The credential that approved the call may write no tasks: nothing starts half-linked.
        const unlinkable = input.task_id ? taskLinkRefusal(context) : null;
        if (unlinkable) throw new BotToolRefusal(unlinkable);
        const started =
          start.where === 'host'
            ? await this.startOnHost(start.input, input.watch, context)
            : await this.startInCloud(
                start.input,
                {
                  wait_seconds: input.wait_seconds ?? CLOUD_START_WAIT_DEFAULT_SECONDS,
                  watch: input.watch,
                },
                context,
                signal,
              );
        const linked = input.task_id
          ? await this.linkTask(context, input.task_id, started.sessionId)
          : '';
        return { content: `${started.content}${linked}`, sessionId: started.sessionId };
      },
    });
  }

  /**
   * A batch's sessions started side by side, as `start_cloud_sessions`
   * started them: every entry planned first, so one that cannot start
   * refuses the whole call and nothing starts; then every start at once, so
   * the batch waits once (a second wave would outlast an approved call's
   * time limit and its sessions' links), each keyed on its place in the
   * batch, waited on and followed. One that fails is its own line in the
   * answer; it never stops the others.
   */
  private async startCloudBatch(
    entries: readonly StartCloudSessionInput[],
    options: { wait_seconds?: number; watch?: boolean },
    context: BotToolCallContext & { approvalId?: string },
    signal: AbortSignal,
  ): Promise<string> {
    const planned = await this.planCloudBatch(entries, context);
    const waitSeconds = options.wait_seconds ?? CLOUD_SESSIONS_WAIT_MAX_SECONDS;
    const outcomes = await Promise.all(
      planned.map(async (each, index) => {
        const number = index + 1;
        // A stopped call starts nothing more; what it already started stands.
        if (signal.aborted) {
          return { line: cloudBatchNotReachedLine(number, each.input), watched: null };
        }
        try {
          const { sessionId, session, watched } = await this.startOneCloud(
            each.plan,
            context,
            signal,
            { waitSeconds, watch: options.watch, slot: index },
          );
          return { line: cloudBatchLine(number, each.input, sessionId, session), watched };
        } catch (error) {
          const reason = describeToolFailure(error);
          return { line: cloudBatchFailedLine(number, each.input, reason), watched: null };
        }
      }),
    );
    return cloudBatchAnswer(
      outcomes.map((outcome) => outcome.line),
      outcomes.map((outcome) => outcome.watched),
    );
  }

  /**
   * Each entry of a batch as the command that would start it, every one
   * planned before any starts: the first that cannot start refuses the
   * whole call, by its number. Each project is read once however many
   * entries share it.
   */
  private async planCloudBatch(
    entries: readonly StartCloudSessionInput[],
    context: BotToolCallContext,
  ): Promise<{ input: StartCloudSessionInput; project: ProjectEntity; plan: CloudSessionPlan }[]> {
    const projects = new Map<string, Promise<ProjectEntity>>();
    const projectOf = (id: string) => {
      const known = projects.get(id) ?? this.project(context, id);
      projects.set(id, known);
      return known;
    };
    const planned = [];
    for (const [index, input] of entries.entries()) {
      const refused = (refusal: string) =>
        new BotToolRefusal(
          promptText('sessions/tools.sessions-start-batch-refused', {
            number: String(index + 1),
            label: cloudSessionsItemLabel(input),
            refusal,
          }),
        );
      const misfit = cloudFieldRefusal(input);
      if (misfit) throw refused(misfit);
      const project = await projectOf(input.project_id).catch((error: unknown) => {
        throw refused(describeToolFailure(error));
      });
      const plan = planCloudSession(input, project, context.homeHostId);
      if ('refusal' in plan) throw refused(plan.refusal);
      planned.push({ input, project, plan });
    }
    return planned;
  }

  private async startOnHost(
    input: StartSessionInput,
    watch: boolean | undefined,
    context: BotToolCallContext & { approvalId?: string },
  ): Promise<{ content: string; sessionId: string }> {
    const project = input.project_id ? await this.project(context, input.project_id) : null;
    const plan = planSession(input, project, context.homeHostId);
    if ('refusal' in plan) throw new BotToolRefusal(plan.refusal);
    const { body, hostId } = plan;
    const result = await this.commandBus.execute<CreateSessionCommand, SessionCommandResult>(
      new CreateSessionCommand({
        scope: context.owner,
        userId: context.owner.userId,
        input: body,
        idempotencyKey: idempotencyKeyOf(context.turnId, body, context.approvalId),
        origin: 'bot',
        botId: context.botId,
      }),
    );
    const offline = result.hints.includes('host_offline')
      ? ` ${promptText('sessions/tools.start-session-host-offline-session')}`
      : '';
    const watched = await this.watches.follow(context, result.sessionId, 'first_task', watch);
    const started = promptText('sessions/tools.start-session-content', {
      sessionId: result.sessionId,
      hostId,
      offline,
      watched,
    });
    const link = this.links.forTurn(context, result.sessionId);
    const channelLink = link
      ? ` ${promptText('sessions/tools.start-session-channel-link', { link })}`
      : '';
    return { content: `${started}${channelLink}`, sessionId: result.sessionId };
  }

  /** One cloud session started, as a single cloud start: its plan, then `startOneCloud`. */
  private async startInCloud(
    input: StartCloudSessionInput,
    options: { wait_seconds: number; watch?: boolean },
    context: BotToolCallContext & { approvalId?: string },
    signal: AbortSignal,
  ): Promise<{ content: string; sessionId: string }> {
    const project = await this.project(context, input.project_id);
    const plan = planCloudSession(input, project, context.homeHostId);
    if ('refusal' in plan) throw new BotToolRefusal(plan.refusal);
    const { sessionId, session, watched } = await this.startOneCloud(plan, context, signal, {
      waitSeconds: options.wait_seconds,
      watch: options.watch,
    });
    const answer =
      session === undefined
        ? cloudCreatedAnswer(plan, sessionId)
        : cloudStartAnswer(plan, sessionId, session);
    return { content: `${answer} ${watched}`, sessionId };
  }

  /**
   * One cloud session started, alone or as an entry of a batch (`slot`, its
   * place in it): the sessions' own command, then a wait for its link (none
   * on an offline host: `session` null), and the watch; the caller words
   * what came of it. Only the create can throw: once the session exists, a
   * wait cut short (the call's time limit, a stop) is `session` undefined,
   * said as created, never as failed, so the bot does not start it again.
   */
  private async startOneCloud(
    plan: CloudSessionPlan,
    context: BotToolCallContext & { approvalId?: string },
    signal: AbortSignal,
    options: { waitSeconds: number; watch?: boolean; slot?: number },
  ): Promise<{
    sessionId: string;
    session: WorkSessionEntity | null | undefined;
    watched: string;
  }> {
    const result = await this.commandBus.execute<
      CreateSessionCommand | StartCloudSessionCommand,
      SessionCommandResult
    >(cloudSessionCommand(plan, context, options.slot));
    const { sessionId } = result;
    const session = result.hints.includes('host_offline')
      ? null
      : await this.waits
          .cloudStart(context, sessionId, options.waitSeconds, signal)
          .catch(() => undefined);
    const watched = await this.watches.follow(context, sessionId, 'first_task', options.watch);
    return { sessionId, session, watched };
  }

  /**
   * Links a session just started to a plan task, as the console's Link
   * session does: the task moves to In progress if it has not started. A
   * link that fails leaves the session running, so it is said, not thrown.
   */
  private async linkTask(
    context: BotToolCallContext,
    taskId: string,
    sessionId: string,
  ): Promise<string> {
    try {
      const task = await this.task(context, taskId);
      await this.commandBus.execute<LinkTaskSessionCommand, string>(
        new LinkTaskSessionCommand({
          scope: context.owner,
          actor: botActor(context),
          origin: 'agent',
          userId: context.owner.userId,
          taskId,
          sessionId,
          seenStatus: task.status,
        }),
      );
      return ` ${promptText('sessions/tools.sessions-start-task-linked', { taskId, title: task.title })}`;
    } catch (error) {
      return ` ${promptText('sessions/tools.sessions-start-task-not-linked', {
        taskId,
        reason: describeToolFailure(error),
      })}`;
    }
  }

  private sendToSession(): BotToolDefinition {
    return defineBotTool({
      name: 'send_to_session',
      scope: 'sessions:write',
      asks: true,
      subject: (input, context) => this.sessionSubject(context, input.session_id),
      description: promptText('sessions/tools.send-to-session', {
        maxBytes: String(FIELD_BOUNDS.prompt.maxBytes),
      }),
      input: z.object({
        session_id: z.uuid().describe(promptText('sessions/tools.send-to-session-session-id')),
        text: z
          .string()
          .trim()
          .min(FIELD_BOUNDS.prompt.min)
          .max(FIELD_BOUNDS.prompt.maxBytes)
          .refine(fitsPromptBound, {
            message: promptText('sessions/tools.send-to-session-text-message', {
              maxBytes: String(FIELD_BOUNDS.prompt.maxBytes),
            }),
          })
          .describe(
            promptText('sessions/tools.send-to-session-text', {
              maxBytes: String(FIELD_BOUNDS.prompt.maxBytes),
            }),
          ),
        watch: z.boolean().optional().describe(promptText('sessions/tools.send-to-session-watch')),
      }),
      summarize: async (input, context) =>
        promptSummary(input, await this.promptable(context, input.session_id)),
      run: async (input, context) => {
        // Read first: the prompt opens the next task, or joins the live one.
        const turn = sentTurnOf((await this.promptable(context, input.session_id)).latestTurn);
        const sent = await this.commandBus.execute<SendSessionPromptCommand, SessionCommandResult>(
          new SendSessionPromptCommand({
            scope: context.owner,
            sessionId: input.session_id,
            text: input.text,
            sender: { kind: 'bot', botId: context.botId, turnId: context.turnId },
          }),
        );
        const watched = await this.watches.follow(context, input.session_id, { turn }, input.watch);
        return promptText('sessions/tools.send-to-session-sent-prompt-session', {
          sessionId: input.session_id,
          watched,
          readAfterHint: readAfterHint(sent.seq),
        });
      },
    });
  }

  private answerSession(): BotToolDefinition {
    return defineBotTool({
      name: 'answer_session',
      scope: 'sessions:write',
      asks: true,
      // Who answers is `answerNeedsPerson`'s: the bot under Full access; the
      // person, past every grant, for a destructive or unread one otherwise.
      escalates: async (input, context) =>
        answerNeedsPerson(
          await this.session(context, input.session_id).catch(() => null),
          { decisionId: input.decision_id, option: input.option },
          context.permission,
        ),
      subject: (input, context) => this.sessionSubject(context, input.session_id),
      description: promptText('sessions/tools.answer-session', {
        sessionUnblockRule: SESSION_UNBLOCK_RULE,
      }),
      input: z.object({
        session_id: z.uuid().describe(promptText('sessions/tools.answer-session-session-id')),
        decision_id: z
          .string()
          .min(1)
          .max(128)
          .describe(promptText('sessions/tools.answer-session-decision-id')),
        answers: z
          .array(
            z.object({
              picks: z
                .array(z.number().int().min(0))
                .max(6)
                .default([])
                .describe(promptText('sessions/tools.answer-session-answers-picks')),
              other: z
                .string()
                .max(1_000)
                .optional()
                .describe(promptText('sessions/tools.answer-session-answers-other')),
            }),
          )
          .min(1)
          .max(4)
          .optional()
          .describe(promptText('sessions/tools.answer-session-answers')),
        option: z
          .number()
          .int()
          .min(0)
          .max(8)
          .optional()
          .describe(promptText('sessions/tools.answer-session-option')),
        watch: z.boolean().optional().describe(promptText('sessions/tools.answer-session-watch')),
      }),
      summarize: async (input, context) => {
        const summary = decisionAnswerSummary(
          input,
          await this.writable(context, input.session_id),
        );
        if ('refusal' in summary) throw new BotToolRefusal(summary.refusal);
        return summary.line;
      },
      run: async (input, context) => {
        if ((input.answers === undefined) === (input.option === undefined)) {
          throw new BotToolRefusal(
            promptText('sessions/tools.answer-session-give-answers-question'),
          );
        }
        // Read first: the task answered, so its end wakes the bot even if it comes before the watch.
        const task = (await this.writable(context, input.session_id)).latestTurn;
        const answered = await this.commandBus.execute<
          AnswerSessionDecisionCommand,
          SessionCommandResult
        >(
          new AnswerSessionDecisionCommand({
            scope: context.owner,
            sessionId: input.session_id,
            answer: decisionAnswerOf(input),
          }),
        );
        const watched = await this.watches.follow(
          context,
          input.session_id,
          task ? { answered: task.seq } : 'now',
          input.watch,
        );
        return promptText('sessions/tools.answer-session-answered-session-agent', {
          sessionId: input.session_id,
          watched,
          readAfterHint: readAfterHint(answered.seq),
        });
      },
    });
  }

  private stopSession(): BotToolDefinition {
    return this.sessionAction({
      name: 'stop_session',
      verb: 'stop',
      description: promptText('sessions/tools.stop-session'),
      input: z.object({
        session_id: z.uuid().describe(promptText('sessions/tools.stop-session-session-id')),
      }),
      summary: (session) => `Stop the session "${session.name}" (${session.id})`,
      command: (input, context) =>
        new StopSessionCommand({ scope: context.owner, sessionId: input.session_id }),
    });
  }

  /**
   * Brings a stopped session back in the worktrees it has, as opening it in
   * the console does, so a bot whose session stopped idle (or with its host)
   * carries on without sending the person to open it. Only a stopped session
   * on a host: `restartRefusal` turns the rest away before any card.
   */
  private restartSession(): BotToolDefinition {
    return this.sessionAction({
      name: 'restart_session',
      verb: 'restart',
      description: promptText('sessions/tools.restart-session'),
      input: z.object({
        session_id: z.uuid().describe(promptText('sessions/tools.restart-session-session-id')),
      }),
      refusal: restartRefusal,
      summary: (session) => `Restart the session "${session.name}" (${session.id})`,
      command: (input, context) =>
        new RestartSessionCommand({ scope: context.owner, sessionId: input.session_id }),
    });
  }

  /**
   * Closes a session a bot started, most often one that failed, so it does not
   * stay in the owner's sidebar: the sessions' own close, which pushes each
   * branch and removes the worktrees. Whose sessions a bot may close is
   * `botSessionRefusal`'s.
   */
  private closeSession(): BotToolDefinition {
    return this.sessionAction({
      name: 'close_session',
      verb: 'close',
      description: promptText('sessions/tools.close-session'),
      input: z.object({
        session_id: z.uuid().describe(promptText('sessions/tools.close-session-session-id')),
        accept_unpushed_work: z
          .boolean()
          .optional()
          .describe(promptText('sessions/tools.close-session-accept-unpushed-work')),
      }),
      refusal: (session, context) => botSessionRefusal(session, context.botId),
      doneHere: (session) => session.closesWithoutItsHost,
      summary: (session, input) => closeSummary(session, input.accept_unpushed_work === true),
      command: (input, context) =>
        new CloseSessionCommand({
          scope: context.owner,
          sessionId: input.session_id,
          acceptUnpushedWork: input.accept_unpushed_work === true,
        }),
    });
  }

  /**
   * A tool that acts on one session's lifecycle (stop, restart, close): it asks
   * first, the card names the session, `refusal` turns a session it may not
   * touch away before any card and again when an approved call runs, the
   * sessions' own command does the work, and the answer says whether it is
   * done or waits on the host.
   */
  private sessionAction<Input extends z.ZodObject<{ session_id: z.ZodUUID }>>(spec: {
    name: string;
    verb: SessionActionVerb;
    description: string;
    input: Input;
    refusal?: (session: WorkSessionEntity, context: BotToolCallContext) => string | null;
    /** Whether the command finishes here, with no host to wait for. */
    doneHere?: (session: WorkSessionEntity) => boolean;
    summary: (session: WorkSessionEntity, input: z.output<Input>) => string;
    command: (
      input: z.output<Input>,
      context: BotToolCallContext,
    ) => StopSessionCommand | RestartSessionCommand | CloseSessionCommand;
  }): BotToolDefinition {
    const allowed = async (context: BotToolCallContext, sessionId: string) => {
      const session = await this.session(context, sessionId);
      const refusal = spec.refusal?.(session, context);
      if (refusal) throw new BotToolRefusal(refusal);
      return session;
    };
    return defineBotTool({
      name: spec.name,
      scope: 'sessions:write',
      asks: true,
      subject: (input, context) => this.sessionSubject(context, input.session_id),
      description: spec.description,
      input: spec.input,
      summarize: async (input, context) =>
        spec.summary(await allowed(context, input.session_id), input),
      run: async (input, context) => {
        const session = await allowed(context, input.session_id);
        const result = await this.commandBus.execute<
          StopSessionCommand | RestartSessionCommand | CloseSessionCommand,
          SessionCommandResult
        >(spec.command(input, context));
        return sessionActionAnswer({
          verb: spec.verb,
          sessionId: input.session_id,
          hints: result.hints,
          doneHere: spec.doneHere?.(session) ?? false,
        });
      },
    });
  }

  /**
   * The session `send_to_session` prompts, turned away when it is stopped with
   * the way back (`restart_session`), before a card asks the person about a
   * prompt the session could not take.
   */
  private async promptable(context: BotToolCallContext, sessionId: string) {
    const session = await this.writable(context, sessionId);
    if (stoppedOnHost(session)) {
      throw new BotToolRefusal(
        promptText('sessions/tools.send-to-session-stopped', { id: sessionId }),
      );
    }
    return session;
  }

  /** A session the bot may write to: never a cloud one, which the person answers at its vendor. */
  private async writable(context: BotToolCallContext, sessionId: string) {
    const session = await this.session(context, sessionId);
    if (session.place === 'cloud') {
      throw new BotToolRefusal(
        promptText('sessions/tools.cloud-watch-only', {
          id: sessionId,
          link: session.vendorUrl ?? promptText('sessions/tools.cloud-link-in-get-session'),
        }),
      );
    }
    return session;
  }

  /** The session a call acts on, as a card offers to always allow the tool on it. */
  private async sessionSubject(context: BotToolCallContext, sessionId: string) {
    const session = await this.session(context, sessionId).catch(() => null);
    return { kind: 'session', key: sessionId, label: session?.name ?? `session ${sessionId}` };
  }

  private session(context: BotToolCallContext, sessionId: string): Promise<WorkSessionEntity> {
    return this.queryBus.execute<FindSessionQuery, WorkSessionEntity>(
      new FindSessionQuery({ scope: context.owner, sessionId }),
    );
  }

  /** The host's name as the owner sees it; its id when they cannot read it. */
  private async hostName(context: BotToolCallContext, hostId: string): Promise<string> {
    const overview = await this.queryBus
      .execute<FindHostQuery, { host: { name: string } }>(
        new FindHostQuery({ scope: context.owner, hostId }),
      )
      .catch(() => null);
    return overview?.host.name ?? `host ${hostId}`;
  }

  private task(context: BotToolCallContext, taskId: string): Promise<TaskEntity> {
    return this.queryBus.execute<FindTaskQuery, TaskEntity>(
      new FindTaskQuery({ scope: context.owner, taskId }),
    );
  }

  private project(context: BotToolCallContext, projectId: string): Promise<ProjectEntity> {
    return this.queryBus.execute<FindProjectQuery, ProjectEntity>(
      new FindProjectQuery({ scope: context.owner, projectId }),
    );
  }
}

/** A session stopped on its host: it takes no prompt until it is restarted. */
function stoppedOnHost(session: WorkSessionEntity): boolean {
  return !session.isResolved && session.place !== 'cloud' && session.stoppedAt !== null;
}

/**
 * Why `restart_session` leaves a session as it is, or null when it restarts:
 * only one stopped on its host, with no close owed, has a window to bring back. A running one would
 * lose its agent mid-task, so it is refused rather than restarted.
 */
function restartRefusal(session: WorkSessionEntity): string | null {
  if (session.isResolved) {
    return promptText('sessions/tools.restart-session-closed', { id: session.id });
  }
  if (session.place === 'cloud') {
    return promptText('sessions/tools.restart-session-cloud', { id: session.id });
  }
  // A restart drops a close still owed to the host (the person's change of
  // mind when they restart it), so a bot never overrides the person's close.
  if (session.closeRequest) {
    return promptText('sessions/tools.restart-session-closing', { id: session.id });
  }
  if (!session.stoppedAt) {
    return promptText('sessions/tools.restart-session-not-stopped', { id: session.id });
  }
  return null;
}

/** The sessions' own command that starts what a cloud plan says, as the owner, marked as the bot's. */
function cloudSessionCommand(
  plan: CloudSessionPlan,
  context: BotToolCallContext & { approvalId?: string },
  slot?: number,
): CreateSessionCommand | StartCloudSessionCommand {
  // A batch's entries share one approval and may share a body, so each is
  // keyed by its place in the batch: a retried approval starts each once, and
  // two identical entries start two sessions.
  const idempotencyKey =
    slot === undefined
      ? idempotencyKeyOf(context.turnId, plan.body, context.approvalId)
      : idempotencyKeyOf(
          context.turnId,
          { slot, body: plan.body },
          context.approvalId && `${context.approvalId}:${slot}`,
        );
  const props = {
    scope: context.owner,
    userId: context.owner.userId,
    idempotencyKey,
    origin: 'bot' as const,
    botId: context.botId,
  };
  return plan.kind === 'host'
    ? new CreateSessionCommand({ ...props, input: plan.body })
    : new StartCloudSessionCommand({ ...props, input: plan.body });
}

/**
 * Why a call may not link its session to a task, or null when it may: the
 * link writes the task (it moves to In progress), so it needs `tasks:write`,
 * as the console's Link session does, from the turn's credential (null, a
 * browser session, covers it). The owner's roles are the link's own check.
 */
function taskLinkRefusal(context: BotToolCallContext): string | null {
  const scopes = context.credentialScopes;
  if (!scopes || expandScopes(scopes).has(TASK_LINK_SCOPE)) return null;
  return promptText('sessions/tools.sessions-start-task-id-not-granted', {
    scope: TASK_LINK_SCOPE,
  });
}
