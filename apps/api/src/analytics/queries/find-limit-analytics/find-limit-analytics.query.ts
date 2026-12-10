import type { AccessScope } from '@oppenheimer/backend-authz';
import { QueryBase } from '@oppenheimer/backend-ddd';
import type { AnalyticsLimitsQueryDto } from '@oppenheimer/shared';

/** The plan's windows over a range, by the reader's zone (`GET /analytics/limits`). */
export class FindLimitAnalyticsQuery extends QueryBase {
  readonly scope: AccessScope;
  readonly range: AnalyticsLimitsQueryDto;

  constructor(props: { scope: AccessScope; range: AnalyticsLimitsQueryDto }) {
    super();
    this.scope = props.scope;
    this.range = props.range;
  }
}
