import { Injectable } from '@nestjs/common';
import { toPageMeta } from '@oppenheimer/backend-core';
import type { ProjectId } from '@oppenheimer/shared';
import { roundHalfUp } from '@oppenheimer/shared/decimal';
import type {
  WorkMilestoneName,
  WorkOpenMilestone,
  WorkReport,
  WorkRow,
} from '../domain/work-analytics.policy';
import type { WorkAnalyticsResponseDto, WorkRowDto } from './work-analytics.response.dto';
import { WorkMilestonesMetaDto, WorkMilestonesResponseDto } from './work-milestones.response.dto';

const round = (value: number | null, places = 2) =>
  value === null ? null : Math.round(value * 10 ** places) / 10 ** places;

/**
 * Exact dollars to the number of cents `v1` sends, a half cent up. It rounds
 * the number, not the string: past 15 digits the two can be a cent apart, and
 * the number is what these fields have always been rounded from.
 */
const cents = (value: string | null) => (value === null ? null : roundHalfUp(Number(value), 2));

/** The Work tab's report, as the response the tab draws. */
@Injectable()
export class WorkAnalyticsResponseMapper {
  toResponse(input: {
    from: string;
    to: string;
    timeZone: string;
    projectId: ProjectId | null;
    days: readonly string[];
    weeks: readonly string[];
    openMilestones: number;
    measuredFrom: string | null;
    milestones: readonly WorkMilestoneName[];
    report: WorkReport;
  }): WorkAnalyticsResponseDto {
    const { report } = input;
    const milestones = new Map(input.milestones.map((milestone) => [milestone.id, milestone]));
    const duration = (summary: WorkRow['cycleTime']) => ({
      medianHours: round(summary.medianHours),
      p75Hours: round(summary.p75Hours),
      count: summary.count,
    });
    const row = (value: WorkRow, milestone: boolean): WorkRowDto => ({
      id: value.id,
      name: milestone ? (milestones.get(value.id)?.name ?? null) : null,
      projectId: milestone ? (milestones.get(value.id)?.projectId ?? null) : null,
      completed: value.completed,
      cycleTime: duration(value.cycleTime),
      reopened: value.reopened,
      slipped: value.slipped,
      attendedSeconds: Math.round(value.attendedSeconds),
      tokens: value.tokens,
      costUsd: cents(value.costUsd),
      costPerCompletedUsd: cents(value.costPerCompletedUsd),
    });
    return {
      from: input.from,
      to: input.to,
      timeZone: input.timeZone,
      projectId: input.projectId,
      days: [...input.days],
      weeks: [...input.weeks],
      openMilestones: input.openMilestones,
      tiles: {
        completed: report.completed,
        created: report.created,
        cycleTime: duration(report.cycleTime),
        reopened: report.reopened,
        blockedNow: report.blockedNow,
        onTime: report.onTime,
        doneByAgents: report.doneByAgents,
        costPerCompleted: {
          costUsd: cents(report.costPerCompleted.costUsd),
          reason: report.costPerCompleted.reason,
        },
      },
      createdByDay: report.createdByDay,
      completedByPersonByDay: report.completedByPersonByDay,
      completedByAgentByDay: report.completedByAgentByDay,
      stages: report.stages.map((week) => ({
        ...week,
        todo: round(week.todo),
        doing: round(week.doing),
        review: round(week.review),
      })),
      todoMeasuredFrom: input.measuredFrom,
      todo: report.todo,
      projects: report.projects.map((value) => row(value, false)),
      milestoneRows: report.milestoneRows.map((value) => row(value, true)),
    };
  }

  /** A page of the open milestones, each with the outlook its pace gives it. */
  toMilestonesResponse(input: {
    rows: readonly WorkOpenMilestone[];
    total: number;
    page: number;
    limit: number;
  }): WorkMilestonesResponseDto {
    return Object.assign(new WorkMilestonesResponseDto(), {
      data: input.rows.map((milestone) => ({
        milestoneId: milestone.id,
        name: milestone.name,
        projectId: milestone.projectId,
        done: milestone.done,
        total: milestone.total,
        targetDate: milestone.targetDate,
        projectedDate: milestone.projectedDate,
        late: milestone.late,
        pacePerWeek: round(milestone.pacePerWeek, 1) ?? 0,
      })),
      meta: Object.assign(
        new WorkMilestonesMetaDto(),
        toPageMeta({ count: input.total, page: input.page, limit: input.limit }),
      ),
    });
  }
}
