import { QueryBase } from '@oppenheimer/backend-ddd';

/**
 * No controller: the GitHub accounts a person acts as here, by GitHub's
 * numeric user id, which a rename keeps. The account they connected and the
 * one behind each token they added: what their agents post as through `gh`.
 */
export class FindGithubUserIdsQuery extends QueryBase {
  readonly userId: string;

  constructor(props: { userId: string }) {
    super();
    this.userId = props.userId;
  }
}
