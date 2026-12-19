import type { AccessScope } from '@oppenheimer/backend-authz';
import { QueryBase } from '@oppenheimer/backend-ddd';
import type { AnalyticsBreakdownQueryDto } from '@oppenheimer/shared';

/** One page of where a range went, by session, task or project (`GET /analytics/breakdown`). */
export class FindAnalyticsBreakdownQuery extends QueryBase {
  readonly scope: AccessScope;
  readonly request: AnalyticsBreakdownQueryDto;

  constructor(props: { scope: AccessScope; request: AnalyticsBreakdownQueryDto }) {
    super();
    this.scope = props.scope;
    this.request = props.request;
  }
}
