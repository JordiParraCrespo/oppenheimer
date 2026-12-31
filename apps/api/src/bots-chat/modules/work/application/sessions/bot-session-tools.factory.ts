import { Injectable } from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import {
  FIELD_BOUNDS,
  fitsPromptBound,
  MODEL_ID_MAX,
  type ProjectId,
  SESSION_DECISION_LIMITS,
  type SessionId,
} from '@oppenheimer/shared';
import { SESSION_EFFORTS, SESSION_PERMISSIONS } from '@oppenheimer/shared/agents';
import { z } from 'zod';
import type { ProjectEntity } from '../../../../../projects/domain/project.entity';
import { FindProjectQuery } from '../../../../../projects/queries/find-project/find-project.query';
import { AnswerSessionDecisionCommand } from '../../../../../sessions/commands/answer-session-decision/answer-session-decision.command';
import { CloseSessionCommand } from '../../../../../sessions/commands/close-session/close-session.command';
import { RestartSessionCommand } from '../../../../../sessions/commands/restart-session/restart-session.command';
import { SendSessionPromptCommand } from '../../../../../sessions/commands/send-session-prompt/send-session-prompt.command';
import { StopSessionCommand } from '../../../../../sessions/commands/stop-session/stop-session.command';
import type { SessionCommandResult } from '../../../../../sessions/domain/session-command.types';
import type { WorkSessionEntity } from '../../../../../sessions/domain/work-session.entity';
import { FindSessionQuery } from '../../../../../sessions/queries/find-session/find-session.query';
import {
  type BotToolArea,
  type BotToolCallContext,
  type BotToolDefinition,
  BotToolRefusal,
  defineBotTool,
} from '../../../../application/tools/bot-tool.factory';
import { promptText } from '../../../../domain/tools/bot-prompt-text.policy';
import { SESSION_UNBLOCK_RULE } from '../../../../domain/turns/bot-wake-prompt.policy';
import {
  type SessionActionVerb,
  sessionActionAnswer,
  sessionActionFailure,
} from '../../domain/sessions/bot-session-action.policy';
import {
  answerNeedsPerson,
  decisionAnswerOf,
  decisionAnswerSummary,
} from '../../domain/sessions/bot-session-decision.policy';
import { modelChoicesByAgent } from '../../domain/sessions/bot-session-launch.policy';
import { botSessionRefusal } from '../../domain/sessions/bot-session-ownership.policy';
import { readAfterHint, sentTurnOf } from '../../domain/sessions/bot-session-prompt.policy';
import {
  CLOUD_SESSION_AGENTS,
  CLOUD_SESSION_PERMISSIONS,
  CLOUD_SESSIONS_MAX,
  CLOUD_SESSIONS_MIN,
  CLOUD_SESSIONS_WAIT_MAX_SECONDS,
  SESSION_START_AGENTS,
  SESSION_START_PLACES,
  sessionStartFormOf,
  sessionStartOf,
  sessionStartPlaceOf,
} from './bot-cloud-session.policy';
import { BotSessionStartResolver } from './bot-session-start.resolver';
import { closeSummary, promptSummary } from './bot-session-text.policy';
import { BotSessionWatchResolver } from './bot-session-watch.resolver';

/** How long `sessions_start` waits for a cloud session's id: the runner's own start limit. */
const CLOUD_START_WAIT_MAX_SECONDS = 120;
/** What `sessions_start` waits for a cloud session's id when the call names no wait. */
const CLOUD_START_WAIT_DEFAULT_SECONDS = 60;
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
    project_id: z
      .uuid()
      .brand<'ProjectId'>()
      .describe(promptText('sessions/tools.sessions-start-batch-project-id')),
    repository: z
      .string()
      .max(200)
      .optional()
      .describe(promptText('sessions/tools.sessions-start-repository')),
    agent: z
      .enum(CLOUD_SESSION_AGENTS)
      .optional()
      .describe(promptText('sessions/tools.sessions-start-batch-agent')),
    host_id: z
      .uuid()
      .brand<'HostId'>()
      .optional()
      .describe(promptText('sessions/tools.sessions-start-host-id')),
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
      .max(MODEL_ID_MAX)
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
    private readonly starts: BotSessionStartResolver,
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
          .brand<'ProjectId'>()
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
        host_id: z
          .uuid()
          .brand<'HostId'>()
          .optional()
          .describe(promptText('sessions/tools.sessions-start-host-id')),
        agent: z
          .enum(SESSION_START_AGENTS)
          .optional()
          .describe(promptText('sessions/tools.sessions-start-agent')),
        model: z
          .string()
          .trim()
          .min(1)
          .max(MODEL_ID_MAX)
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
        task_id: z
          .uuid()
          .brand<'TaskId'>()
          .optional()
          .describe(promptText('sessions/tools.sessions-start-task-id')),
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
        if (form.form === 'batch') return this.starts.summarizeBatch(form.entries, context);
        const start = sessionStartOf(form.input);
        if ('refusal' in start) throw new BotToolRefusal(start.refusal);
        if (input.task_id) await this.starts.checkTaskLink(input.task_id, context);
        return start.where === 'host'
          ? this.starts.summarizeOnHost(start.input, context)
          : this.starts.summarizeInCloud(start.input, context);
      },
      run: async (input, context, signal) => {
        const form = sessionStartFormOf(input);
        if ('refusal' in form) throw new BotToolRefusal(form.refusal);
        if (form.form === 'batch') {
          return this.starts.startBatch(form.entries, input, context, signal);
        }
        const start = sessionStartOf(form.input);
        if ('refusal' in start) throw new BotToolRefusal(start.refusal);
        if (input.task_id) this.starts.assertMayLink(context);
        const started =
          start.where === 'host'
            ? await this.starts.startOnHost(start.input, input.watch, context)
            : await this.starts.startInCloud(
                start.input,
                {
                  wait_seconds: input.wait_seconds ?? CLOUD_START_WAIT_DEFAULT_SECONDS,
                  watch: input.watch,
                },
                context,
                signal,
              );
        const linked = input.task_id
          ? await this.starts.linkTask(context, input.task_id, started.sessionId)
          : '';
        return { content: `${started.content}${linked}`, sessionId: started.sessionId };
      },
    });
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
        session_id: z
          .uuid()
          .brand<'SessionId'>()
          .describe(promptText('sessions/tools.send-to-session-session-id')),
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
        return {
          content: promptText('sessions/tools.send-to-session-sent-prompt-session', {
            sessionId: input.session_id,
            watched,
            readAfterHint: readAfterHint(sent.seq),
          }),
          sessionId: input.session_id,
        };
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
        session_id: z
          .uuid()
          .brand<'SessionId'>()
          .describe(promptText('sessions/tools.answer-session-session-id')),
        decision_id: z
          .string()
          .min(1)
          .max(SESSION_DECISION_LIMITS.id)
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
        return {
          content: promptText('sessions/tools.answer-session-answered-session-agent', {
            sessionId: input.session_id,
            watched,
            readAfterHint: readAfterHint(answered.seq),
          }),
          sessionId: input.session_id,
        };
      },
    });
  }

  private stopSession(): BotToolDefinition {
    return this.sessionAction({
      name: 'stop_session',
      verb: 'stop',
      description: promptText('sessions/tools.stop-session'),
      input: z.object({
        session_id: z
          .uuid()
          .brand<'SessionId'>()
          .describe(promptText('sessions/tools.stop-session-session-id')),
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
        session_id: z
          .uuid()
          .brand<'SessionId'>()
          .describe(promptText('sessions/tools.restart-session-session-id')),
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
        session_id: z
          .uuid()
          .brand<'SessionId'>()
          .describe(promptText('sessions/tools.close-session-session-id')),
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
  private sessionAction<
    Input extends z.ZodObject<{ session_id: z.core.$ZodBranded<z.ZodUUID, 'SessionId'> }>,
  >(spec: {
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
    const allowed = async (context: BotToolCallContext, sessionId: SessionId) => {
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
        const action = {
          verb: spec.verb,
          sessionId: input.session_id,
          hints: result.hints,
          doneHere: spec.doneHere?.(session) ?? false,
          startOwed: session.restartLaunches,
        };
        return { content: sessionActionAnswer(action), outcome: sessionActionFailure(action) };
      },
    });
  }

  /**
   * The session `send_to_session` prompts, turned away when it is stopped with
   * the way back (`restart_session`), before a card asks the person about a
   * prompt the session could not take.
   */
  private async promptable(context: BotToolCallContext, sessionId: SessionId) {
    const session = await this.writable(context, sessionId);
    if (stoppedOnHost(session)) {
      throw new BotToolRefusal(
        promptText('sessions/tools.send-to-session-stopped', { id: sessionId }),
      );
    }
    return session;
  }

  /** A session the bot may write to: never a cloud one, which the person answers at its vendor. */
  private async writable(context: BotToolCallContext, sessionId: SessionId) {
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
  private async sessionSubject(context: BotToolCallContext, sessionId: SessionId) {
    const session = await this.session(context, sessionId).catch(() => null);
    return { kind: 'session', key: sessionId, label: session?.name ?? `session ${sessionId}` };
  }

  private session(context: BotToolCallContext, sessionId: SessionId): Promise<WorkSessionEntity> {
    return this.queryBus.execute<FindSessionQuery, WorkSessionEntity>(
      new FindSessionQuery({ scope: context.owner, sessionId }),
    );
  }

  private project(context: BotToolCallContext, projectId: ProjectId): Promise<ProjectEntity> {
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
