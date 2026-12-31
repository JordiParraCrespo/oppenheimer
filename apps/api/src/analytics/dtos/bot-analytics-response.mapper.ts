import { Injectable } from '@nestjs/common';
import type { BotAnalyticsReport } from '@oppenheimer/shared';
import type { BotAnalyticsResponseDto } from './bot-analytics.response.dto';

export interface BotTabForResponse {
  range: { from: string; to: string; timeZone: string };
  days: string[];
  report: BotAnalyticsReport;
}

/** The Bots tab's report, under the range it was read for. */
@Injectable()
export class BotAnalyticsResponseMapper {
  toBotsResponse({ range, days, report }: BotTabForResponse): BotAnalyticsResponseDto {
    return { from: range.from, to: range.to, timeZone: range.timeZone, days, ...report };
  }
}
