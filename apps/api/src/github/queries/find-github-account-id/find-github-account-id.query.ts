import { QueryBase } from '@oppenheimer/backend-ddd';
import type { UserId } from '@oppenheimer/shared';

/**
 * No controller: the one GitHub account a person is known by here, by
 * GitHub's user id, which stays theirs when a login changes hands. An ask on
 * GitHub is told to be theirs by it (a bot's owner mentioning it).
 */
export class FindGithubAccountIdQuery extends QueryBase {
  readonly userId: UserId;

  constructor(props: { userId: UserId }) {
    super();
    this.userId = props.userId;
  }
}
