import { Injectable } from '@nestjs/common';
import { Duration, Time } from '@oppenheimer/backend-core';
import type { ListAutomationRunsQueryDto } from '@oppenheimer/shared';
import {
  AUTOMATION_RUN_CAUSES,
  AUTOMATION_RUN_OUTCOMES,
  AUTOMATION_RUN_STATUSES,
  AUTOMATION_SKIP_REASONS,
  type AutomationRunCause,
  type AutomationRunOutcome,
  type AutomationRunStatus,
  type AutomationSkipReason,
  RUN_WINDOW_DAYS,
} from '@oppenheimer/shared/automations';
import type { StoredExternalEvent } from '../inbound-events/domain/external-event.types';
import type { AutomationRunOrmEntity } from './database/automation-run.orm-entity';
import type { RunFilters } from './database/automation-run.repository.port';
import type { RunReadModel } from './domain/automation-read.types';
import { routineRunReportOf } from './domain/routines/routine-run-report.policy';
import { AutomationRunEntity, type RunWebhookPayload } from './domain/runs/automation-run.entity';
import { persistedCauseSummaryOf } from './domain/runs/run-cause.policy';
import { pickedDayBounds } from './domain/runs/run-history.policy';
import { runTitleOf } from './domain/runs/run-title.policy';
import { AutomationRunSummaryResponseDto } from './dtos/automation.response.dto';
import {
  AutomationRunResponseDto,
  RunCauseResponseDto,
  RunTurnResponseDto,
  TriggerPreviewMatchResponseDto,
} from './dtos/automation-run.response.dto';
import { BotRoutineRunResponseDto } from './dtos/bot-routine.response.dto';
import { asRecord } from './infrastructure/stored-json.util';

type Json = Record<string, unknown>;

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
      return { ...facets, ...pickedDayBounds(query.from, query.to, query.timeZone ?? 'UTC') };
    }
    return {
      ...facets,
      since: Time.fromDate(now).subtract(Duration.days(RUN_WINDOW_DAYS[query.window])).toDate(),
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
        causeSummary: persistedCauseSummaryOf(record.causeSummary),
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

  private webhookPayloadOf(value: unknown): RunWebhookPayload | null {
    if (value === null || value === undefined) return null;
    const payload = asRecord(value);
    return {
      contentType: optionalText(payload.contentType) ?? null,
      body: typeof payload.body === 'string' ? payload.body : '',
      bodyTruncated: payload.bodyTruncated === true,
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
      causeSummary: persistedCauseSummaryOf(row.causeSummary),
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
                : String(row.turnCostUsd),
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
    dto.title = runTitleOf(run);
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
    dto.title = runTitleOf(run);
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
      dto.startedAt && dto.endedAt
        ? Time.fromDate(dto.endedAt).since(Time.fromDate(dto.startedAt)).toMilliseconds()
        : null;
    dto.turn = run.turn
      ? Object.assign(new RunTurnResponseDto(), {
          state: run.turn.state,
          exitCode: run.turn.exitCode,
          result: run.turn.result,
          failureDetail: run.turn.failureDetail,
          costUsd: run.turn.costUsd === null ? null : Number(run.turn.costUsd),
          permissionDenials: run.turn.permissionDenials,
          prompt: run.turn.prompt,
        })
      : null;
    return dto;
  }
}
