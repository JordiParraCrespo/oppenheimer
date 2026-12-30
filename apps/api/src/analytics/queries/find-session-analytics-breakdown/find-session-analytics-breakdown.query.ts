import type { AccessScope } from '@oppenheimer/backend-authz';
import { QueryBase } from '@oppenheimer/backend-ddd';
import type { SessionAnalyticsBreakdownQueryDto } from '@oppenheimer/shared';

/** One page of the Sessions tab's table (`GET /analytics/sessions/breakdown`). */
export class FindSessionAnalyticsBreakdownQuery extends QueryBase {
  readonly scope: AccessScope;
  readonly request: SessionAnalyticsBreakdownQueryDto;

  constructor(props: { scope: AccessScope; request: SessionAnalyticsBreakdownQueryDto }) {
    super();
    this.scope = props.scope;
    this.request = props.request;
  }
}
