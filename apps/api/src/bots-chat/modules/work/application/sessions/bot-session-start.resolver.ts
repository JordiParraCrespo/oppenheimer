import { Injectable } from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import {
  expandScopes,
  type HostId,
  type ProjectId,
  type Scope,
  type SessionId,
  type TaskId,
} from '@oppenheimer/shared';
import { FindHostQuery } from '../../../../../hosts/queries/find-host/find-host.query';
import type { ProjectEntity } from '../../../../../projects/domain/project.entity';
import { FindProjectQuery } from '../../../../../projects/queries/find-project/find-project.query';
import { CreateSessionCommand } from '../../../../../sessions/commands/create-session/create-session.command';
import { StartCloudSessionCommand } from '../../../../../sessions/commands/start-cloud-session/start-cloud-session.command';
import type { SessionCommandResult } from '../../../../../sessions/domain/session-command.types';
import type { WorkSessionEntity } from '../../../../../sessions/domain/work-session.entity';
import { LinkTaskSessionCommand } from '../../../../../tasks/commands/link-task-session/link-task-session.command';
import type { TaskEntity } from '../../../../../tasks/domain/task.entity';
import { FindTaskQuery } from '../../../../../tasks/queries/find-task/find-task.query';
import {
  type BotToolCallContext,
  BotToolRefusal,
  describeToolFailure,
} from '../../../../application/tools/bot-tool.factory';
import { BOT_APPROVAL_SUMMARY_MAX } from '../../../../domain/approvals/bot-approval.entity';
import { promptText } from '../../../../domain/tools/bot-prompt-text.policy';
import { idempotencyKeyOf } from '../../../../domain/tools/bot-tool-idempotency.policy';
import { botActor } from '../projects/bot-plan-text.policy';
import {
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
import {
  planSession,
  type StartSessionInput,
  sessionHostId,
  sessionLaunchRefusal,
  sessionPlaceRefusal,
} from './bot-session-plan.policy';
import { sessionSummary } from './bot-session-text.policy';
import { BotSessionWaitResolver } from './bot-session-wait.resolver';
import { BotSessionWatchResolver } from './bot-session-watch.resolver';

/** What linking a session to a task needs, as `PUT /tasks/:id/sessions/:sessionId` does. */
const TASK_LINK_SCOPE: Scope = 'tasks:write';

/**
 * The three ways `sessions_start` starts sessions, each with what it checks
 * before the card, what the card says and what it runs: one on a host
 * (`CreateSessionCommand`), one in a vendor's cloud (the sessions' own create
 * with `cloud`, or `StartCloudSessionCommand` for Cursor's), and a batch of
 * cloud sessions on one card. The tool (`bot-session-tools.factory.ts`) only
 * reads the call and hands it to one of them, so a new way to start is a
 * method here, not another branch of the tool.
 */
@Injectable()
export class BotSessionStartResolver {
  constructor(
    private readonly queryBus: QueryBus,
    private readonly commandBus: CommandBus,
    private readonly watches: BotSessionWatchResolver,
    private readonly waits: BotSessionWaitResolver,
    private readonly links: BotSessionLinkResolver,
  ) {}

  /** The card's line for a session on a host, or the refusal that comes before any card. */
  async summarizeOnHost(input: StartSessionInput, context: BotToolCallContext): Promise<string> {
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
  }

  /** The card's line for one cloud session, or the refusal that comes before any card. */
  async summarizeInCloud(
    input: StartCloudSessionInput,
    context: BotToolCallContext,
  ): Promise<string> {
    const project = await this.project(context, input.project_id).catch(() => null);
    // A call that cannot start is refused here, before it interrupts the owner with a card.
    const plan = project ? planCloudSession(input, project, context.homeHostId) : null;
    const refusal = plan && 'refusal' in plan ? plan.refusal : cloudFieldRefusal(input);
    if (refusal) throw new BotToolRefusal(refusal);
    const hostId = cloudSessionHostId(input, project, context.homeHostId);
    const host = hostId ? await this.hostName(context, hostId) : null;
    return cloudSessionSummary(input, project, host);
  }

  /** The card's line for a batch, every entry planned first: one that cannot start refuses the call. */
  async summarizeBatch(
    entries: readonly StartCloudSessionInput[],
    context: BotToolCallContext,
  ): Promise<string> {
    const planned = await this.planCloudBatch(entries, context);
    const hostIds = new Set(
      planned.flatMap(({ plan }) => (plan.kind === 'host' ? [plan.hostId] : [])),
    );
    const names = new Map(
      await Promise.all(
        // allow(read-per-row): each host once, at most CLOUD_SESSIONS_MAX of them and one as a rule; the hosts module answers a name by id for one host only
        [...hostIds].map(async (id) => [id, await this.hostName(context, id)] as const),
      ),
    );
    const items: CloudSessionsItem[] = planned.map(({ input: entry, project, plan }) => ({
      input: entry,
      project,
      hostName: plan.kind === 'host' ? (names.get(plan.hostId) ?? null) : null,
    }));
    return cloudSessionsSummary(items, BOT_APPROVAL_SUMMARY_MAX);
  }

  /** Refuses, before the card, a task to link that the turn may not write or the owner cannot read. */
  async checkTaskLink(taskId: TaskId, context: BotToolCallContext): Promise<void> {
    this.assertMayLink(context);
    await this.task(context, taskId).catch((error: unknown) => {
      throw new BotToolRefusal(
        promptText('sessions/tools.sessions-start-task-unreadable', {
          taskId,
          reason: describeToolFailure(error, context),
        }),
        { cause: error },
      );
    });
  }

  /** Refuses a link the turn's credential may not write: nothing starts half-linked. */
  assertMayLink(context: BotToolCallContext): void {
    const unlinkable = taskLinkRefusal(context);
    if (unlinkable) throw new BotToolRefusal(unlinkable);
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
  async startBatch(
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
          const reason = describeToolFailure(error, context);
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
    const projectOf = (id: ProjectId) => {
      const known = projects.get(id) ?? this.project(context, id);
      projects.set(id, known);
      return known;
    };
    const planned = [];
    for (const [index, input] of entries.entries()) {
      const refused = (refusal: string, cause?: unknown) =>
        new BotToolRefusal(
          promptText('sessions/tools.sessions-start-batch-refused', {
            number: String(index + 1),
            label: cloudSessionsItemLabel(input),
            refusal,
          }),
          { cause },
        );
      const misfit = cloudFieldRefusal(input);
      if (misfit) throw refused(misfit);
      const project = await projectOf(input.project_id).catch((error: unknown) => {
        throw refused(describeToolFailure(error, context), error);
      });
      const plan = planCloudSession(input, project, context.homeHostId);
      if ('refusal' in plan) throw refused(plan.refusal);
      planned.push({ input, project, plan });
    }
    return planned;
  }

  async startOnHost(
    input: StartSessionInput,
    watch: boolean | undefined,
    context: BotToolCallContext & { approvalId?: string },
  ): Promise<{ content: string; sessionId: SessionId }> {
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
  async startInCloud(
    input: StartCloudSessionInput,
    options: { wait_seconds: number; watch?: boolean },
    context: BotToolCallContext & { approvalId?: string },
    signal: AbortSignal,
  ): Promise<{ content: string; sessionId: SessionId }> {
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
    sessionId: SessionId;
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
  async linkTask(
    context: BotToolCallContext,
    taskId: TaskId,
    sessionId: SessionId,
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
        reason: describeToolFailure(error, context),
      })}`;
    }
  }

  /** The host's name as the owner sees it; its id when they cannot read it. */
  private async hostName(context: BotToolCallContext, hostId: HostId): Promise<string> {
    const overview = await this.queryBus
      .execute<FindHostQuery, { host: { name: string } }>(
        new FindHostQuery({ scope: context.owner, hostId }),
      )
      .catch(() => null);
    return overview?.host.name ?? `host ${hostId}`;
  }

  private task(context: BotToolCallContext, taskId: TaskId): Promise<TaskEntity> {
    return this.queryBus.execute<FindTaskQuery, TaskEntity>(
      new FindTaskQuery({ scope: context.owner, taskId }),
    );
  }

  private project(context: BotToolCallContext, projectId: ProjectId): Promise<ProjectEntity> {
    return this.queryBus.execute<FindProjectQuery, ProjectEntity>(
      new FindProjectQuery({ scope: context.owner, projectId }),
    );
  }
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
