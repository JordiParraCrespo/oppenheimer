import type { AccessScope } from '@oppenheimer/backend-authz';
import { QueryBase } from '@oppenheimer/backend-ddd';
import type { BotAnalyticsQueryDto } from '@oppenheimer/shared';

/** What the bots did over a range, by day in the reader's zone (`GET /analytics/bots`). */
export class FindBotAnalyticsQuery extends QueryBase {
  readonly scope: AccessScope;
  readonly range: BotAnalyticsQueryDto;

  constructor(props: { scope: AccessScope; range: BotAnalyticsQueryDto }) {
    super();
    this.scope = props.scope;
    this.range = props.range;
  }
}
