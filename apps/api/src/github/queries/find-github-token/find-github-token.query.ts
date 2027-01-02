import { QueryBase } from '@oppenheimer/backend-ddd';
import type { UserId } from '@oppenheimer/shared';

/**
 * One of the caller's own GitHub tokens. It has no route of its own: adding,
 * checking and renaming a token dispatch it, since each owes the caller the
 * token as it now is.
 */
export class FindGithubTokenQuery extends QueryBase {
  readonly userId: UserId;
  readonly tokenId: string;

  constructor(props: { userId: UserId; tokenId: string }) {
    super();
    this.userId = props.userId;
    this.tokenId = props.tokenId;
  }
}
