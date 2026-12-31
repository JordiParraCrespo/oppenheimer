import { QueryBase } from '@oppenheimer/backend-ddd';
import type { UserId } from '@oppenheimer/shared';

export class FindApiTokensQuery extends QueryBase {
  readonly userId: UserId;

  constructor(props: { userId: UserId }) {
    super();
    this.userId = props.userId;
  }
}
