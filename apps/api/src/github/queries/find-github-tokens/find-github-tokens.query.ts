import { QueryBase } from '@oppenheimer/backend-ddd';

/** The caller's own GitHub tokens, oldest first. */
export class FindGithubTokensQuery extends QueryBase {
  readonly userId: string;

  constructor(props: { userId: string }) {
    super();
    this.userId = props.userId;
  }
}
