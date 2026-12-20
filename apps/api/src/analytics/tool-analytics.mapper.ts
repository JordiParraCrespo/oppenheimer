import { Injectable } from '@nestjs/common';
import { toPageMeta } from '@oppenheimer/backend-core';
import type { AnalyticsBreakdownPage } from './domain/analytics-breakdown.policy';
import type { ToolReport, ToolRow } from './domain/tool-analytics.policy';
import { ToolAnalyticsResponseDto, ToolAnalyticsToolDto } from './dtos/tool-analytics.response.dto';
import { ToolAnalyticsBreakdownResponseDto } from './dtos/tool-analytics-breakdown.response.dto';

export interface ToolSourcesForResponse {
  range: { from: string; to: string; timeZone: string; projectId: string | null };
  previous: { from: string; to: string };
  botsLeftOut: boolean;
  days: string[];
  report: ToolReport;
}

const round4 = (value: number) => Math.round(value * 10_000) / 10_000;

/** AI's Tools page's report, as the responses the page and its table draw. */
@Injectable()
export class ToolAnalyticsMapper {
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
      failing: report.failing.map((row) => ({ ...this.toTool(row), rate: round4(row.rate) })),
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
