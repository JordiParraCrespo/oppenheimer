import type { AccessScope } from '@oppenheimer/backend-authz';
import { QueryBase } from '@oppenheimer/backend-ddd';
import type { AnalyticsQueryDto } from '@oppenheimer/shared';

/** A person's analytics for a range, by day in their zone (`GET /analytics`). */
export class FindAnalyticsQuery extends QueryBase {
  readonly scope: AccessScope;
  readonly range: AnalyticsQueryDto;

  constructor(props: { scope: AccessScope; range: AnalyticsQueryDto }) {
    super();
    this.scope = props.scope;
    this.range = props.range;
  }
}
