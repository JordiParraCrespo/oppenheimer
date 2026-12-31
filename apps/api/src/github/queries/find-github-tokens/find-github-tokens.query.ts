import { QueryBase } from '@oppenheimer/backend-ddd';
import type { UserId } from '@oppenheimer/shared';

/** The caller's own GitHub tokens, oldest first. */
export class FindGithubTokensQuery extends QueryBase {
  readonly userId: UserId;

  constructor(props: { userId: UserId }) {
    super();
    this.userId = props.userId;
  }
}
