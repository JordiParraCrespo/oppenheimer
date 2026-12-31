import { Injectable } from '@nestjs/common';
import { Time, toPageMeta } from '@oppenheimer/backend-core';
import type { Paginated } from '@oppenheimer/backend-ddd';
import { textOf } from '@oppenheimer/shared/json';
import type { StoredExternalEvent } from '../../inbound-events/domain/external-event.types';
import type {
  RunHistory,
  RunPage,
  RunReadModel,
  TriggerPreview,
} from '../domain/automation-read.types';
import { routineRunReportOf } from '../domain/routines/routine-run-report.policy';
import { runTitleOf } from '../domain/runs/run-title.policy';
import { AutomationRunSummaryResponseDto } from './automation.response.dto';
import type { AutomationRunPageResponseDto } from './automation-page.response.dto';
import {
  AutomationRunResponseDto,
  RunCauseResponseDto,
  RunHistoryResponseDto,
  RunTurnResponseDto,
  TriggerPreviewMatchResponseDto,
  TriggerPreviewResponseDto,
} from './automation-run.response.dto';
import { BotRoutineRunResponseDto } from './bot-routine.response.dto';

@Injectable()
export class AutomationRunResponseMapper {
  /** One event the trigger preview lists: "#124 · Harden API config loading · jordiparra · 2h ago". */
  toPreviewMatch(event: StoredExternalEvent): TriggerPreviewMatchResponseDto {
    const dto = new TriggerPreviewMatchResponseDto();
    dto.repository = event.subject.name;
    dto.ref = textOf(event.context.ref) ?? undefined;
    dto.title = textOf(event.context.title) ?? undefined;
    dto.actor = event.actor.login ?? undefined;
    dto.url = textOf(event.context.url) ?? undefined;
    dto.occurredAt = event.occurredAt.toISOString();
    return dto;
  }

  /** The events a trigger would have fired on, over the days that were looked at. */
  toPreviewResponse(preview: TriggerPreview): TriggerPreviewResponseDto {
    return {
      count: preview.count,
      days: preview.days,
      matches: preview.matches.map((event) => this.toPreviewMatch(event)),
    };
  }

  /** A page of the Runs tab, with each status tab's count. */
  toPageResponse(
    { items, total, counts }: RunPage,
    { page, limit }: Pick<Paginated<unknown>, 'page' | 'limit'>,
  ): AutomationRunPageResponseDto {
    return {
      data: items.map((run) => this.toResponse(run)),
      meta: toPageMeta({ count: total, page, limit }),
      counts,
    };
  }

  /** The history chart's days, and what they add up to. */
  toHistoryResponse(history: RunHistory): RunHistoryResponseDto {
    const succeeded = history.days.reduce((sum, day) => sum + day.succeeded, 0);
    const failed = history.days.reduce((sum, day) => sum + day.failed, 0);
    return { ...history, succeeded, failed, total: succeeded + failed };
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
