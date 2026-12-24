import { QueryBase } from '@oppenheimer/backend-ddd';

export class FindGithubTokenReadsPageQuery extends QueryBase {
  readonly userId: string;

  constructor(props: { userId: string }) {
    super();
    this.userId = props.userId;
  }
}
