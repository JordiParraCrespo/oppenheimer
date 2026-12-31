import { QueryBase } from '@oppenheimer/backend-ddd';
import type { UserId } from '@oppenheimer/shared';

/** Scoped to an owner so one user cannot read another's token. */
export class FindApiTokenByIdQuery extends QueryBase {
  readonly tokenId: string;
  readonly userId: UserId;

  constructor(props: { tokenId: string; userId: UserId }) {
    super();
    this.tokenId = props.tokenId;
    this.userId = props.userId;
  }
}
