import type { AccessScope } from '@oppenheimer/backend-authz';
import { QueryBase } from '@oppenheimer/backend-ddd';
import type { WorkAnalyticsQueryDto } from '@oppenheimer/shared';

/** Analytics' Work tab over a range of the reader's days (`GET /plan/analytics`). */
export class FindWorkAnalyticsQuery extends QueryBase {
  readonly scope: AccessScope;
  readonly range: WorkAnalyticsQueryDto;

  constructor(props: { scope: AccessScope; range: WorkAnalyticsQueryDto }) {
    super();
    this.scope = props.scope;
    this.range = props.range;
  }
}
