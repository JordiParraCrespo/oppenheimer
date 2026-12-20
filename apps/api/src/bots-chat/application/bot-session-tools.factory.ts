import { Injectable } from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import { FIELD_BOUNDS, fitsPromptBound } from '@oppenheimer/shared';
import { CODING_AGENT_IDS, SESSION_EFFORTS, SESSION_PERMISSIONS } from '@oppenheimer/shared/agents';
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
import {
  closeSummary,
  decisionAnswerOf,
  decisionAnswerSummary,
  planSession,
  promptSummary,
  readAfterHint,
  type SessionActionVerb,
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
import { modelChoices, modelChoicesByAgent } from '../domain/bot-session-launch.policy';
import { botSessionRefusal } from '../domain/bot-session-ownership.policy';
import { cloudWatchOnly } from '../domain/bot-subscription.policy';
import { idempotencyKeyOf } from '../domain/bot-tool-idempotency.policy';
import {
  CLOUD_SESSION_AGENTS,
  CLOUD_SESSION_PERMISSIONS,
  CLOUD_SESSIONS_MAX,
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
  type StartCloudSessionInput,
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

/** How long `start_cloud_session` waits for the cloud session's id: the runner's own start limit. */
const CLOUD_START_WAIT_MAX_SECONDS = 120;

/**
 * `start_session`'s and `start_cloud_session`'s `hidden`: one contract for
 * both, so the wording a bot reads cannot drift between them.
 */
const HIDDEN_SESSION_INPUT = z
  .boolean()
  .optional()
  .describe(promptText('sessions/tools.hidden-session'));

/**
 * One cloud session as `start_cloud_session` takes it, and as each entry of
 * `start_cloud_sessions` does: one contract for both, so the batch never
 * drifts from the single start.
 */
function cloudSessionFields() {
  return {
    task: z
      .string()
      .trim()
      .min(FIELD_BOUNDS.prompt.min)
      .max(FIELD_BOUNDS.prompt.maxBytes)
      .refine(fitsPromptBound, {
        message: promptText('sessions/tools.start-cloud-session-task-message', {
          maxBytes: String(FIELD_BOUNDS.prompt.maxBytes),
        }),
      })
      .describe(
        promptText('sessions/tools.start-cloud-session-task', {
          maxBytes: String(FIELD_BOUNDS.prompt.maxBytes),
        }),
      ),
    project_id: z.uuid().describe(promptText('sessions/tools.start-cloud-session-project-id')),
    repository: z
      .string()
      .max(200)
      .optional()
      .describe(promptText('sessions/tools.start-session-repository')),
    agent: z
      .enum(CLOUD_SESSION_AGENTS)
      .optional()
      .describe(promptText('sessions/tools.start-cloud-session-agent')),
    host_id: z.uuid().optional().describe(promptText('sessions/tools.start-cloud-session-host-id')),
    codex_environment: z
      .string()
      .trim()
      .min(1)
      .max(200)
      .optional()
      .describe(promptText('sessions/tools.start-cloud-session-codex-environment')),
    model: z
      .string()
      .trim()
      .min(1)
      .max(128)
      .optional()
      .describe(
        promptText('sessions/tools.start-cloud-session-model', {
          modelChoices: modelChoices('claude-code'),
        }),
      ),
    effort: z
      .enum(SESSION_EFFORTS)
      .optional()
      .describe(promptText('sessions/tools.start-cloud-session-effort')),
    permission: z
      .enum(CLOUD_SESSION_PERMISSIONS)
      .optional()
      .describe(promptText('sessions/tools.start-cloud-session-permission')),
    base_branch: z
      .string()
      .trim()
      .min(1)
      .max(255)
      .optional()
      .describe(promptText('sessions/tools.start-cloud-session-base-branch')),
    name: z
      .string()
      .min(1)
      .max(80)
      .optional()
      .describe(promptText('sessions/tools.start-session-name')),
    hidden: HIDDEN_SESSION_INPUT,
  };
}

/**
 * Sessions, the writes: start a coding agent on a host
 * with a task, or in a vendor's cloud (Claude Code's or Codex's from a host,
 * Cursor's on the owner's key), give a running one on a host a follow-up prompt or answer what it asks (a cloud one is watch-only, but a Cursor one whose run ended takes a follow-up),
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
      this.startCloudSession(),
      this.startCloudSessions(),
      this.sendToSession(),
      this.answerSession(),
      this.stopSession(),
      this.restartSession(),
      this.closeSession(),
    ];
  }

  private startSession(): BotToolDefinition {
    return defineBotTool({
      name: 'start_session',
      scope: 'sessions:write',
      asks: true,
      // A session at full access runs with every check off: the owner says yes
      // to that session alone, whatever they allowed start_session before.
      escalates: (input) => input.permission === 'full',
      subject: async (input, context) => {
        if (!input.project_id) return null;
        const project = await this.project(context, input.project_id).catch(() => null);
        return {
          kind: 'project',
          key: input.project_id,
          label: project?.name ?? `project ${input.project_id}`,
        };
      },
      description: promptText('sessions/tools.start-session'),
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
            message: promptText('sessions/tools.start-session-task-message', {
              maxBytes: String(FIELD_BOUNDS.prompt.maxBytes),
            }),
          })
          .describe(
            promptText('sessions/tools.start-session-task', {
              maxBytes: String(FIELD_BOUNDS.prompt.maxBytes),
            }),
          ),
        project_id: z
          .uuid()
          .optional()
          .describe(promptText('sessions/tools.start-session-project-id')),
        repository: z
          .string()
          .max(200)
          .optional()
          .describe(promptText('sessions/tools.start-session-repository')),
        folder: z
          .string()
          .max(1_024)
          .optional()
          .describe(promptText('sessions/tools.start-session-folder')),
        host_id: z.uuid().optional().describe(promptText('sessions/tools.start-session-host-id')),
        agent: z
          .enum(CODING_AGENT_IDS)
          .optional()
          .describe(promptText('sessions/tools.start-session-agent')),
        model: z
          .string()
          .trim()
          .min(1)
          .max(128)
          .optional()
          .describe(
            promptText('sessions/tools.start-session-model', {
              modelChoicesByAgent: modelChoicesByAgent(),
            }),
          ),
        effort: z
          .enum(SESSION_EFFORTS)
          .optional()
          .describe(promptText('sessions/tools.start-session-effort')),
        permission: z
          .enum(SESSION_PERMISSIONS)
          .optional()
          .describe(promptText('sessions/tools.start-session-permission')),
        base_branch: z
          .string()
          .trim()
          .min(1)
          .max(255)
          .optional()
          .describe(promptText('sessions/tools.start-session-base-branch')),
        name: z
          .string()
          .min(1)
          .max(80)
          .optional()
          .describe(promptText('sessions/tools.start-session-name')),
        hidden: HIDDEN_SESSION_INPUT,
        watch: z.boolean().optional().describe(promptText('sessions/tools.start-session-watch')),
      }),
      summarize: async (input, context) => {
        // A call that names nowhere to work is refused here, in the turn that made it,
        // rather than on a card the owner approves only to see it fail.
        const unplaced = sessionPlaceRefusal(input);
        if (unplaced) throw new BotToolRefusal(unplaced);
        // A project the owner cannot read still gets a card, naming it by id: the call says why.
        const project = input.project_id
          ? await this.project(context, input.project_id).catch(() => null)
          : null;
        // A launch the agent does not take is refused here, before it interrupts the owner with a card.
        const refusal = sessionLaunchRefusal(input, project);
        if (refusal) throw new BotToolRefusal(refusal);
        const hostId = sessionHostId(input, project, context.homeHostId);
        const host = hostId ? await this.hostName(context, hostId) : null;
        return sessionSummary(input, project, host);
      },
      run: async (input, context) => {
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
        const watched = await this.watches.follow(
          context,
          result.sessionId,
          'first_task',
          input.watch,
        );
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
      },
    });
  }

  /**
   * A session in a vendor's cloud, started the one way the product starts
   * each: Claude Code's or Codex's through the sessions' own create with
   * `cloud`, which has the host's runner run `claude --cloud` in a scratch
   * checkout or start a thread in Codex cloud, and report the session it started; a
   * vendor's (Cursor's) through `StartCloudSessionCommand`, on the owner's
   * own key with no host. Same scope, card and owner's scope as
   * `start_session`; it hands back the session's URL at the vendor.
   */
  private startCloudSession(): BotToolDefinition {
    return defineBotTool({
      name: 'start_cloud_session',
      scope: 'sessions:write',
      asks: true,
      subject: async (input, context) => {
        const project = await this.project(context, input.project_id).catch(() => null);
        return {
          kind: 'project',
          key: input.project_id,
          label: project?.name ?? `project ${input.project_id}`,
        };
      },
      description: promptText('sessions/tools.start-cloud-session'),
      input: z.object({
        ...cloudSessionFields(),
        watch: z
          .boolean()
          .optional()
          .describe(promptText('sessions/tools.start-cloud-session-watch')),
        wait_seconds: z
          .number()
          .int()
          .min(0)
          .max(CLOUD_START_WAIT_MAX_SECONDS)
          .default(60)
          .describe(promptText('sessions/tools.start-cloud-session-wait-seconds')),
      }),
      summarize: async (input, context) => {
        const project = await this.project(context, input.project_id).catch(() => null);
        // A call that cannot start is refused here, before it interrupts the owner with a card.
        const plan = project ? planCloudSession(input, project, context.homeHostId) : null;
        const refusal = plan && 'refusal' in plan ? plan.refusal : cloudFieldRefusal(input);
        if (refusal) throw new BotToolRefusal(refusal);
        const hostId = cloudSessionHostId(input, project, context.homeHostId);
        const host = hostId ? await this.hostName(context, hostId) : null;
        return cloudSessionSummary(input, project, host);
      },
      run: async (input, context, signal) => {
        const project = await this.project(context, input.project_id);
        const plan = planCloudSession(input, project, context.homeHostId);
        if ('refusal' in plan) throw new BotToolRefusal(plan.refusal);
        const { sessionId, session, watched } = await this.startOneCloud(plan, context, signal, {
          waitSeconds: input.wait_seconds,
          watch: input.watch,
        });
        const answer =
          session === undefined
            ? cloudCreatedAnswer(plan, sessionId)
            : cloudStartAnswer(plan, sessionId, session);
        return { content: `${answer} ${watched}`, sessionId };
      },
    });
  }

  /**
   * Several cloud sessions on one card: each entry is what
   * `start_cloud_session` takes, all of them checked before the card is
   * raised (one that cannot start refuses the call, so a yes never starts
   * half a batch by surprise), then started side by side, at most
   * `CLOUD_SESSIONS_CONCURRENCY` at once, each waited on and followed as the
   * single start does. One that fails is its own line in the answer; it never
   * stops the others.
   */
  private startCloudSessions(): BotToolDefinition {
    const bounds = { min: '2', max: String(CLOUD_SESSIONS_MAX) };
    return defineBotTool({
      name: 'start_cloud_sessions',
      scope: 'sessions:write',
      asks: true,
      subject: async (input, context) => {
        const projects = new Set(input.sessions.map((each) => each.project_id));
        const [projectId] = projects;
        if (projects.size !== 1 || projectId === undefined) return null;
        const project = await this.project(context, projectId).catch(() => null);
        return { kind: 'project', key: projectId, label: project?.name ?? `project ${projectId}` };
      },
      description: promptText('sessions/tools.start-cloud-sessions', bounds),
      input: z.object({
        sessions: z
          .array(z.object(cloudSessionFields()))
          .min(2)
          .max(CLOUD_SESSIONS_MAX)
          .describe(promptText('sessions/tools.start-cloud-sessions-sessions', bounds)),
        watch: z
          .boolean()
          .optional()
          .describe(promptText('sessions/tools.start-cloud-session-watch')),
        wait_seconds: z
          .number()
          .int()
          .min(0)
          .max(CLOUD_SESSIONS_WAIT_MAX_SECONDS)
          .default(CLOUD_SESSIONS_WAIT_MAX_SECONDS)
          .describe(promptText('sessions/tools.start-cloud-session-wait-seconds')),
      }),
      summarize: async (input, context) => {
        const planned = await this.planCloudBatch(input.sessions, context);
        const items: CloudSessionsItem[] = await Promise.all(
          planned.map(async ({ input: entry, project, plan }) => ({
            input: entry,
            project,
            hostName: plan.kind === 'host' ? await this.hostName(context, plan.hostId) : null,
          })),
        );
        return cloudSessionsSummary(items, BOT_APPROVAL_SUMMARY_MAX);
      },
      run: async (input, context, signal) => {
        const planned = await this.planCloudBatch(input.sessions, context);
        // Every start at once, so the batch waits once: a second wave would
        // outlast an approved call's time limit and its sessions' links.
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
                { waitSeconds: input.wait_seconds, watch: input.watch, slot: index },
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
      },
    });
  }

  /**
   * One cloud session started, as `start_cloud_session` and each entry of
   * `start_cloud_sessions` start it: the sessions' own command, then a wait
   * for its link (none on an offline host: `session` null), and the watch;
   * each tool words what came of it. Only the create can throw: once the
   * session exists, a wait cut short (the call's time limit, a stop) is
   * `session` undefined, said as created, never as failed, so the bot does
   * not start it again.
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
          promptText('sessions/tools.start-cloud-sessions-refused', {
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

  private sendToSession(): BotToolDefinition {
    return defineBotTool({
      name: 'send_to_session',
      scope: 'sessions:write',
      asks: true,
      subject: (input, context) => this.sessionSubject(context, input.session_id),
      description: promptText('sessions/tools.send-to-session'),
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

  /** A session the bot may write to: never one it only watches (`cloudWatchOnly`), answered at its vendor. */
  private async writable(context: BotToolCallContext, sessionId: string) {
    const session = await this.session(context, sessionId);
    if (cloudWatchOnly(session)) {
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
