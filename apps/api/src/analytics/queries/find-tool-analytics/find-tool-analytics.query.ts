import type { AccessScope } from '@oppenheimer/backend-authz';
import { QueryBase } from '@oppenheimer/backend-ddd';
import type { AnalyticsToolsQueryDto } from '@oppenheimer/shared';

/** The tools the agents and the bots called over a range, by day in the reader's zone (`GET /analytics/tools`). */
export class FindToolAnalyticsQuery extends QueryBase {
  readonly scope: AccessScope;
  readonly range: AnalyticsToolsQueryDto;

  constructor(props: { scope: AccessScope; range: AnalyticsToolsQueryDto }) {
    super();
    this.scope = props.scope;
    this.range = props.range;
  }
}
