import { QueryBase } from '@oppenheimer/backend-ddd';
import type { UserId } from '@oppenheimer/shared';

/** Every repository the caller's tokens open, and which token reads each now. */
export class FindGithubTokenReadsQuery extends QueryBase {
  readonly userId: UserId;

  constructor(props: { userId: UserId }) {
    super();
    this.userId = props.userId;
  }
}
