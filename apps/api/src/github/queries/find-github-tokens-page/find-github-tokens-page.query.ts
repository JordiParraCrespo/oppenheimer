import { QueryBase } from '@oppenheimer/backend-ddd';
import type { UserId } from '@oppenheimer/shared';
import type { ListPageParams } from '../../../config/list-page';
import type { GithubTokenRecord } from '../../database/github-token.repository.port';

/** A token, and whether GitHub still accepts it at the time of the read. */
export interface ListedGithubToken {
  token: GithubTokenRecord;
  usable: boolean;
}

export class FindGithubTokensPageQuery extends QueryBase {
  readonly userId: UserId;
  readonly page: ListPageParams;

  constructor(props: { userId: UserId; page: ListPageParams }) {
    super();
    this.userId = props.userId;
    this.page = props.page;
  }
}
