import { QueryBase } from '@oppenheimer/backend-ddd';
import type { UserId } from '@oppenheimer/shared';

export class FindWorkspaceMemberQuery extends QueryBase {
  readonly workspaceId: string;
  readonly userId: UserId;

  constructor(props: { workspaceId: string; userId: UserId }) {
    super();
    this.workspaceId = props.workspaceId;
    this.userId = props.userId;
  }
}
