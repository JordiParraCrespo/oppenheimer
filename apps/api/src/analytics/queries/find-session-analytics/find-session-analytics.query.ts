import type { AccessScope } from '@oppenheimer/backend-authz';
import { QueryBase } from '@oppenheimer/backend-ddd';
import type { SessionAnalyticsQueryDto } from '@oppenheimer/shared';

/** What the sessions did over a range, by day in the reader's zone (`GET /analytics/sessions`). */
export class FindSessionAnalyticsQuery extends QueryBase {
  readonly scope: AccessScope;
  readonly range: SessionAnalyticsQueryDto;

  constructor(props: { scope: AccessScope; range: SessionAnalyticsQueryDto }) {
    super();
    this.scope = props.scope;
    this.range = props.range;
  }
}
