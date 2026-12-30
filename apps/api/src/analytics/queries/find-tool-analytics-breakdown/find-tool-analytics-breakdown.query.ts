import type { AccessScope } from '@oppenheimer/backend-authz';
import { QueryBase } from '@oppenheimer/backend-ddd';
import type { AnalyticsToolsBreakdownQueryDto } from '@oppenheimer/shared';

/** One page of every tool called over a range (`GET /analytics/tools/breakdown`). */
export class FindToolAnalyticsBreakdownQuery extends QueryBase {
  readonly scope: AccessScope;
  readonly request: AnalyticsToolsBreakdownQueryDto;

  constructor(props: { scope: AccessScope; request: AnalyticsToolsBreakdownQueryDto }) {
    super();
    this.scope = props.scope;
    this.request = props.request;
  }
}
