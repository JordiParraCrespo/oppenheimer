import { QueryBase } from '@oppenheimer/backend-ddd';
import type { GithubTokenRecord } from '../../database/github-token.repository.port';

/** A token as it is kept, and whether it can be chosen to read now. */
export interface GithubTokenView {
  token: GithubTokenRecord;
  usable: boolean;
}

/** The caller's own GitHub tokens, oldest first; one when `tokenId` names it. */
export class FindGithubTokensQuery extends QueryBase {
  readonly userId: string;
  readonly tokenId: string | null;

  constructor(props: { userId: string; tokenId?: string }) {
    super();
    this.userId = props.userId;
    this.tokenId = props.tokenId ?? null;
  }
}
