import { Injectable } from '@nestjs/common';
import { AppError } from '@oppenheimer/backend-core';
import type { CommandProps } from '@oppenheimer/backend-ddd';
import type { ListAutomationRunsQueryDto, SessionEffortDto } from '@oppenheimer/shared';
import { SESSION_EFFORTS } from '@oppenheimer/shared';
import { isCodingAgentId } from '@oppenheimer/shared/agents';
import {
  AUTOMATION_PLACE_RULES,
  AUTOMATION_RUN_CAUSES,
  AUTOMATION_RUN_OUTCOMES,
  AUTOMATION_RUN_STATUSES,
  AUTOMATION_SKIP_REASONS,
  type AutomationRunCause,
  type AutomationRunOutcome,
  type AutomationRunStatus,
  type AutomationSkipReason,
  isVendorPlace,
  RUN_WINDOW_DAYS,
  zonedWallTimeToInstant,
} from '@oppenheimer/shared/automations';
import type { StoredExternalEvent } from '../inbound-events/domain/external-event.types';
import { CreateSessionCommand } from '../sessions/commands/create-session/create-session.command';
import { StartCloudSessionCommand } from '../sessions/commands/start-cloud-session/start-cloud-session.command';
import { sessionTargetOf } from './application/session-target.policy';
import type { AutomationRunOrmEntity } from './database/automation-run.orm-entity';
import type { RunFilters } from './database/automation-run.repository.port';
import type { AutomationEntity } from './domain/automation.entity';
import type { RunSessionLaunch } from './domain/automation.types';
import type { RunReadModel } from './domain/automation-read.types';
import {
  AutomationRunEntity,
  type RunCauseSummary,
  type RunWebhookPayload,
} from './domain/automation-run.entity';
import { AutomationErrors } from './domain/automations.errors';
import { routineRunReportOf } from './domain/routine-run-report.policy';
import type { RunCheckout, RunEventView } from './domain/run-launch.policy';
import { AutomationRunSummaryResponseDto } from './dtos/automation.response.dto';
import {
  AutomationRunResponseDto,
  RunCauseResponseDto,
  RunTurnResponseDto,
  TriggerPreviewMatchResponseDto,
} from './dtos/automation-run.response.dto';
import { BotRoutineRunResponseDto } from './dtos/bot-routine.response.dto';

type Json = Record<string, unknown>;

function asRecord(value: unknown): Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Json)
    : {};
}

/**
 * A stored value narrowed to its vocabulary, failing closed: the columns carry
 * `CHECK` constraints, so an unknown value is schema drift, and inventing one —
 * a `queued` the console would paint as live — would hide it.
 */
function known<T extends string>(values: readonly T[], value: unknown, what: string): T {
  if ((values as readonly unknown[]).includes(value)) return value as T;
  throw new Error(`An automation run has an unknown ${what}: ${String(value)}`);
}

function optionalText(value: unknown): string | undefined {
  return typeof value === 'string' && value ? value : undefined;
}

function date(value: unknown): Date | null {
  if (value === null || value === undefined) return null;
  const parsed = value instanceof Date ? value : new Date(String(value));
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/** Midnight starting `day` in `timeZone`, as an instant. */
function midnightOf(day: string, timeZone: string): Date {
  const [year, month, date] = day.split('-').map(Number);
  return new Date(zonedWallTimeToInstant({ year, month, day: date, hour: 0, minute: 0 }, timeZone));
}

@Injectable()
export class AutomationRunMapper {
  /**
   * The runs list's query as the repository reads it. Picked days run from
   * the first one's midnight to the midnight after the last, in the reader's
   * zone; otherwise the window, back from `now`.
   */
  toRunFilters(query: ListAutomationRunsQueryDto, now: Date): RunFilters {
    const facets = {
      automationId: query.automationId,
      projectId: query.projectId,
      statuses: query.status,
    };
    if (query.from && query.to) {
      const zone = query.timeZone ?? 'UTC';
      const after = new Date(Date.parse(`${query.to}T00:00:00Z`) + 86_400_000)
        .toISOString()
        .slice(0, 10);
      return { ...facets, since: midnightOf(query.from, zone), until: midnightOf(after, zone) };
    }
    return {
      ...facets,
      since: new Date(now.getTime() - RUN_WINDOW_DAYS[query.window] * 86_400_000),
    };
  }

  toDomain(record: AutomationRunOrmEntity): AutomationRunEntity {
    return AutomationRunEntity.create({
      id: record.id,
      createdAt: new Date(record.createdAt),
      updatedAt: new Date(record.updatedAt),
      props: {
        organizationId: record.organizationId,
        automationId: record.automationId,
        revisionId: record.revisionId,
        triggerId: record.triggerId,
        cause: known<AutomationRunCause>(AUTOMATION_RUN_CAUSES, record.cause, 'cause'),
        causeKey: record.causeKey,
        causeSummary: this.causeSummaryOf(record.causeSummary),
        inboundEventId: record.inboundEventId,
        webhookPayload: this.webhookPayloadOf(record.webhookPayload),
        scheduledFor: date(record.scheduledFor),
        outcome: known<AutomationRunOutcome>(AUTOMATION_RUN_OUTCOMES, record.outcome, 'outcome'),
        skipReason: record.skipReason
          ? known<AutomationSkipReason>(AUTOMATION_SKIP_REASONS, record.skipReason, 'skip reason')
          : null,
        availableAt: new Date(record.availableAt),
        attempts: record.attempts,
        sessionId: record.sessionId,
        botTurnId: record.botTurnId,
        requestedByUserId: record.requestedByUserId,
        dispatchedAt: date(record.dispatchedAt),
      },
    });
  }

  /**
   * `claimedAt` is left out on purpose: the reservation is the repository's,
   * written and read by its own statements under the host lock, and the run
   * aggregate does not model it. Leaving it unset is what keeps a save from
   * clobbering a slot another dispatch is holding.
   */
  toRecord(
    run: AutomationRunEntity,
  ): Omit<AutomationRunOrmEntity, 'createdAt' | 'updatedAt' | 'claimedAt'> {
    return {
      id: run.id,
      organizationId: run.organizationId,
      automationId: run.automationId,
      revisionId: run.revisionId,
      triggerId: run.triggerId,
      cause: run.cause,
      causeKey: run.causeKey,
      causeSummary: { ...run.causeSummary },
      inboundEventId: run.inboundEventId,
      webhookPayload: run.webhookPayload ? { ...run.webhookPayload } : null,
      scheduledFor: run.scheduledFor,
      outcome: run.outcome,
      skipReason: run.skipReason,
      availableAt: run.availableAt,
      attempts: run.attempts,
      sessionId: run.sessionId,
      botTurnId: run.botTurnId,
      requestedByUserId: run.requestedByUserId,
      dispatchedAt: run.dispatchedAt,
    };
  }

  /**
   * The session a run starts, in its create route's own words, read off the
   * revision's place (`AUTOMATION_PLACE_RULES`): a place with no host is
   * launched at its vendor; a place whose host only starts the session is
   * New session's `cloud` create, which takes no permission or effort; a
   * place whose host runs it is the ordinary create with the revision's
   * launch. Each takes the repository and branch the event decided and the
   * composed prompt.
   */
  toSessionLaunch(
    automation: AutomationEntity,
    checkout: RunCheckout,
    prompt: string,
  ): RunSessionLaunch {
    const { projectId, revision } = sessionTargetOf(automation);
    const repository = {
      installationId: checkout.repository.installationId,
      githubRepoId: Number(checkout.repository.githubRepoId),
      ...(checkout.baseBranch ? { baseBranch: checkout.baseBranch } : {}),
    };
    const model = revision.model ? { model: revision.model } : {};
    if (isVendorPlace(revision.place)) {
      return {
        kind: 'vendor',
        input: { provider: revision.place, projectId, checkout: repository, prompt, ...model },
      };
    }
    // An agent this build no longer knows, as before places; the host is the
    // type's half of what CHK_automation_revision_place_host already holds.
    if (!isCodingAgentId(revision.agent) || !revision.hostId) {
      // A refusal the dispatcher records as a skip, not a fault to retry.
      throw new AppError(AutomationErrors.AGENT_UNSUPPORTED, {
        detail: `Automation ${automation.id} names an agent this build does not know`,
      });
    }
    const common = {
      hostId: revision.hostId,
      agent: revision.agent,
      projectId,
      checkouts: [repository],
      prompt,
    };
    if (AUTOMATION_PLACE_RULES[revision.place].host === 'starts') {
      return { kind: 'host', input: { ...common, cloud: true, launch: model } };
    }
    const effort = (SESSION_EFFORTS as readonly string[]).includes(revision.effort ?? '')
      ? (revision.effort as SessionEffortDto)
      : undefined;
    return {
      kind: 'host',
      input: {
        ...common,
        launch: { ...model, permission: revision.permission, ...(effort ? { effort } : {}) },
      },
    };
  }

  /**
   * The command that starts a launch, as the automation's owner: the one
   * place a launch's kind chooses between a host's create and a vendor's.
   */
  toLaunchCommand(
    launch: RunSessionLaunch,
    props: Omit<CommandProps<CreateSessionCommand>, 'input'>,
  ): CreateSessionCommand | StartCloudSessionCommand {
    return launch.kind === 'vendor'
      ? new StartCloudSessionCommand({ ...props, input: launch.input })
      : new CreateSessionCommand({ ...props, input: launch.input });
  }

  /** One event the trigger preview lists: "#124 · Harden API config loading · jordiparra · 2h ago". */
  toPreviewMatch(event: StoredExternalEvent): TriggerPreviewMatchResponseDto {
    const dto = new TriggerPreviewMatchResponseDto();
    dto.repository = event.subject.name;
    dto.ref = optionalText(event.context.ref);
    dto.title = optionalText(event.context.title);
    dto.actor = event.actor.login ?? undefined;
    dto.url = optionalText(event.context.url);
    dto.occurredAt = event.occurredAt;
    return dto;
  }

  /** The hub's stored event, as the launch policies read it. */
  eventViewOf(event: StoredExternalEvent): RunEventView {
    return {
      type: event.type,
      source: event.source,
      subjectRef: event.subject.ref,
      subjectName: event.subject.name,
      actorLogin: event.actor.login,
      attributes: event.attributes,
      context: event.context,
    };
  }

  /** What was posted to a webhook, as the event its run's prompt carries. */
  webhookEventViewOf(automation: AutomationEntity, payload: RunWebhookPayload): RunEventView {
    return {
      type: 'webhook_received',
      source: 'webhook',
      subjectRef: automation.id,
      subjectName: automation.name,
      actorLogin: null,
      attributes: {},
      context: {
        ...(payload.contentType ? { contentType: payload.contentType } : {}),
        body: payload.body,
        ...(payload.bodyTruncated ? { bodyTruncated: true } : {}),
      },
    };
  }

  private webhookPayloadOf(value: unknown): RunWebhookPayload | null {
    if (value === null || value === undefined) return null;
    const payload = asRecord(value);
    return {
      contentType: optionalText(payload.contentType) ?? null,
      body: typeof payload.body === 'string' ? payload.body : '',
      bodyTruncated: payload.bodyTruncated === true,
    };
  }

  causeSummaryOf(value: unknown): RunCauseSummary {
    const summary = asRecord(value);
    return {
      label: optionalText(summary.label) ?? 'Run',
      text: optionalText(summary.text) ?? '',
      ref: optionalText(summary.ref),
      actor: optionalText(summary.actor),
      url: optionalText(summary.url),
      eventType: optionalText(summary.eventType) ?? 'manual',
    };
  }

  /**
   * A raw row of the runs read model (`AutomationRunRepository`'s one select)
   * into its typed shape. The status is already derived in SQL.
   */
  readModelOf(row: Json): RunReadModel {
    const turnState = optionalText(row.turnState);
    return {
      id: String(row.id),
      automationId: String(row.automationId),
      automationName: String(row.automationName ?? ''),
      automationDeleted: row.automationDeletedAt !== null && row.automationDeletedAt !== undefined,
      projectId: optionalText(row.projectId) ?? null,
      status: known<AutomationRunStatus>(AUTOMATION_RUN_STATUSES, row.status, 'status'),
      outcome: known<AutomationRunOutcome>(AUTOMATION_RUN_OUTCOMES, row.outcome, 'outcome'),
      skipReason: row.skipReason
        ? known<AutomationSkipReason>(AUTOMATION_SKIP_REASONS, row.skipReason, 'skip reason')
        : null,
      cause: known<AutomationRunCause>(AUTOMATION_RUN_CAUSES, row.cause, 'cause'),
      causeSummary: this.causeSummaryOf(row.causeSummary),
      sessionId: optionalText(row.sessionId) ?? null,
      sessionName: optionalText(row.sessionName) ?? null,
      sessionNamed: row.sessionNameSource !== null && row.sessionNameSource !== undefined,
      branch: optionalText(row.branch) ?? null,
      revisionNumber: Number(row.revisionNumber ?? 1),
      agent: optionalText(row.agent) ?? null,
      model: optionalText(row.model) ?? null,
      hostId: optionalText(row.hostId) ?? null,
      createdAt: date(row.createdAt) ?? new Date(0),
      scheduledFor: date(row.scheduledFor),
      dispatchedAt: date(row.dispatchedAt),
      turn: turnState
        ? {
            state: turnState,
            startedAt: date(row.turnStartedAt),
            endedAt: date(row.turnEndedAt),
            exitCode: typeof row.turnExitCode === 'number' ? row.turnExitCode : null,
            result: optionalText(row.turnResult) ?? null,
            failureDetail: optionalText(row.turnFailureDetail) ?? null,
            costUsd:
              row.turnCostUsd === null || row.turnCostUsd === undefined
                ? null
                : Number(row.turnCostUsd),
            permissionDenials: Number(row.turnPermissionDenials ?? 0),
            prompt: optionalText(row.turnPrompt) ?? null,
          }
        : null,
      routineTrace:
        typeof row.turnSaid === 'boolean'
          ? {
              said: row.turnSaid,
              noticeSent: row.turnNoticeSent === true,
              noticeFailed: row.turnNoticeFailed === true,
            }
          : null,
    };
  }

  /**
   * What a run is called: the name the agent gave its session, and until it
   * has one, the automation's name and what started it ("Nightly audit · manual run").
   */
  titleOf(run: RunReadModel): string {
    if (run.sessionNamed && run.sessionName) return run.sessionName;
    const cause = run.cause === 'manual' ? 'manual run' : run.causeSummary.label.toLowerCase();
    return `${run.automationName} · ${cause}`;
  }

  /** A routine run as its card's history reads it: whether it ran, its report and its notice. */
  toRoutineRun(run: RunReadModel): BotRoutineRunResponseDto {
    const dto = new BotRoutineRunResponseDto();
    dto.id = run.id;
    dto.status = run.status;
    dto.skipReason = run.skipReason;
    dto.cause = run.cause;
    Object.assign(dto, routineRunReportOf(run.status, run.routineTrace));
    dto.createdAt = run.createdAt;
    return dto;
  }

  toSummary(run: RunReadModel): AutomationRunSummaryResponseDto {
    const dto = new AutomationRunSummaryResponseDto();
    dto.id = run.id;
    dto.title = this.titleOf(run);
    dto.status = run.status;
    dto.sessionId = run.sessionId;
    dto.createdAt = run.createdAt;
    return dto;
  }

  toResponse(run: RunReadModel): AutomationRunResponseDto {
    const dto = new AutomationRunResponseDto();
    dto.id = run.id;
    dto.automationId = run.automationId;
    dto.automationName = run.automationName;
    dto.automationDeleted = run.automationDeleted;
    dto.projectId = run.projectId;
    dto.status = run.status;
    dto.outcome = run.outcome;
    dto.skipReason = run.skipReason;
    dto.cause = run.cause;
    dto.causeSummary = Object.assign(new RunCauseResponseDto(), run.causeSummary);
    dto.title = this.titleOf(run);
    dto.sessionId = run.sessionId;
    dto.branch = run.branch;
    dto.revisionNumber = run.revisionNumber;
    dto.agent = run.agent;
    dto.model = run.model;
    dto.hostId = run.hostId;
    dto.createdAt = run.createdAt;
    dto.scheduledFor = run.scheduledFor;
    dto.dispatchedAt = run.dispatchedAt;
    dto.startedAt = run.turn?.startedAt ?? null;
    dto.endedAt = run.turn?.endedAt ?? null;
    dto.durationMs =
      dto.startedAt && dto.endedAt ? dto.endedAt.getTime() - dto.startedAt.getTime() : null;
    dto.turn = run.turn
      ? Object.assign(new RunTurnResponseDto(), {
          state: run.turn.state,
          exitCode: run.turn.exitCode,
          result: run.turn.result,
          failureDetail: run.turn.failureDetail,
          costUsd: run.turn.costUsd,
          permissionDenials: run.turn.permissionDenials,
          prompt: run.turn.prompt,
        })
      : null;
    return dto;
  }
}
