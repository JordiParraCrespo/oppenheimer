import { Injectable } from '@nestjs/common';
import { toPageMeta } from '@oppenheimer/backend-core';
import { SafeMath } from '@oppenheimer/math';
import type { ProjectId } from '@oppenheimer/shared';
import type { AnalyticsBreakdownPage } from '../domain/analytics-breakdown.policy';
import type { FailingToolRow, ToolReport, ToolRow } from '../domain/tool-analytics.policy';
import { ToolAnalyticsResponseDto, ToolAnalyticsToolDto } from './tool-analytics.response.dto';
import { ToolAnalyticsBreakdownResponseDto } from './tool-analytics-breakdown.response.dto';

export interface ToolSourcesForResponse {
  range: { from: string; to: string; timeZone: string; projectId: ProjectId | null };
  previous: { from: string; to: string };
  botsLeftOut: boolean;
  days: string[];
  report: ToolReport;
}

/**
 * The share of a tool's reported calls that failed, to four places, half up,
 * divided exactly from the integer counts: the float `errors / measuredCalls`
 * can sit a hair under a half and round down. The domain ranks by the
 * unrounded rate and only ranks a tool with reported calls, so the divisor is
 * never zero here.
 */
const failureRate = (row: FailingToolRow): number =>
  Number(
    SafeMath.divide(String(row.errors), String(row.measuredCalls), {
      scale: 4,
      rounding: 'half-up',
    }),
  );

/** AI's Tools page's report, as the responses the page and its table draw. */
@Injectable()
export class ToolAnalyticsResponseMapper {
  /** The page's figures and its ranked lists; every tool is the table's, a page at a time. */
  toToolsResponse(sources: ToolSourcesForResponse): ToolAnalyticsResponseDto {
    const { report } = sources;
    return Object.assign(new ToolAnalyticsResponseDto(), sources.range, {
      previousFrom: sources.previous.from,
      previousTo: sources.previous.to,
      botsLeftOut: sources.botsLeftOut,
      days: sources.days,
      totals: report.totals,
      bySource: report.bySource,
      callsByDay: report.callsByDay,
      errorsByDay: report.errorsByDay,
      grown: report.grown.map((row) => this.toTool(row)),
      failing: report.failing.map((row) => ({ ...this.toTool(row), rate: failureRate(row) })),
      servers: report.servers,
    });
  }

  /** One page of the Tools page's table. */
  toToolBreakdownResponse(
    page: AnalyticsBreakdownPage<ToolRow>,
  ): ToolAnalyticsBreakdownResponseDto {
    return Object.assign(new ToolAnalyticsBreakdownResponseDto(), {
      data: page.rows.map((row) => this.toTool(row)),
      meta: toPageMeta({ count: page.total, page: page.page, limit: page.limit }),
    });
  }

  /** A tool's row without its days, which only the page's charts draw, summed. */
  private toTool(row: ToolRow): ToolAnalyticsToolDto {
    return Object.assign(new ToolAnalyticsToolDto(), {
      source: row.source,
      tool: row.tool,
      server: row.server,
      calls: row.calls,
      errors: row.errors,
      measuredCalls: row.measuredCalls,
      previousCalls: row.previousCalls,
    });
  }
}
