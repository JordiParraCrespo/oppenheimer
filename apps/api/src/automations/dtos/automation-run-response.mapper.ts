import { Injectable } from '@nestjs/common';
import { Time } from '@oppenheimer/backend-core';
import type { StoredExternalEvent } from '../../inbound-events/domain/external-event.types';
import type { RunReadModel } from '../domain/automation-read.types';
import { routineRunReportOf } from '../domain/routines/routine-run-report.policy';
import { runTitleOf } from '../domain/runs/run-title.policy';
import { AutomationRunSummaryResponseDto } from './automation.response.dto';
import {
  AutomationRunResponseDto,
  RunCauseResponseDto,
  RunTurnResponseDto,
  TriggerPreviewMatchResponseDto,
} from './automation-run.response.dto';
import { BotRoutineRunResponseDto } from './bot-routine.response.dto';

function optionalText(value: unknown): string | undefined {
  return typeof value === 'string' && value ? value : undefined;
}

@Injectable()
export class AutomationRunResponseMapper {
  /** One event the trigger preview lists: "#124 · Harden API config loading · jordiparra · 2h ago". */
  toPreviewMatch(event: StoredExternalEvent): TriggerPreviewMatchResponseDto {
    const dto = new TriggerPreviewMatchResponseDto();
    dto.repository = event.subject.name;
    dto.ref = optionalText(event.context.ref);
    dto.title = optionalText(event.context.title);
    dto.actor = event.actor.login ?? undefined;
    dto.url = optionalText(event.context.url);
    dto.occurredAt = event.occurredAt.toISOString();
    return dto;
  }

  /** A routine run as its card's history reads it: whether it ran, its report and its notice. */
  toRoutineRun(run: RunReadModel): BotRoutineRunResponseDto {
    const dto = new BotRoutineRunResponseDto();
    dto.id = run.id;
    dto.status = run.status;
    dto.skipReason = run.skipReason;
    dto.cause = run.cause;
    Object.assign(dto, routineRunReportOf(run.status, run.routineTrace));
    dto.createdAt = run.createdAt.toISOString();
    return dto;
  }

  toSummary(run: RunReadModel): AutomationRunSummaryResponseDto {
    const dto = new AutomationRunSummaryResponseDto();
    dto.id = run.id;
    dto.title = runTitleOf(run);
    dto.status = run.status;
    dto.sessionId = run.sessionId;
    dto.createdAt = run.createdAt.toISOString();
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
    dto.createdAt = run.createdAt.toISOString();
    dto.scheduledFor = run.scheduledFor?.toISOString() ?? null;
    dto.dispatchedAt = run.dispatchedAt?.toISOString() ?? null;
    const startedAt = run.turn?.startedAt;
    const endedAt = run.turn?.endedAt;
    dto.startedAt = startedAt?.toISOString() ?? null;
    dto.endedAt = endedAt?.toISOString() ?? null;
    dto.durationMs =
      startedAt && endedAt
        ? Time.fromDate(endedAt).since(Time.fromDate(startedAt)).toMilliseconds()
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
