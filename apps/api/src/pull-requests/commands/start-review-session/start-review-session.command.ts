import type { AccessScope } from '@oppenheimer/backend-authz';
import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';
import type { HostId, UserId } from '@oppenheimer/shared';
import type { PullRequestAddress } from '../../../github/application/pull-requests/pull-request-access.port';

export class StartReviewSessionCommand extends CommandBase {
  readonly scope: AccessScope;
  readonly userId: UserId;
  readonly address: PullRequestAddress;
  readonly hostId: HostId;
  /** The caller's `Idempotency-Key`, so a retry after a lost answer finds the session it made. */
  readonly idempotencyKey: string | null;

  constructor(props: CommandProps<StartReviewSessionCommand>) {
    super(props);
    this.scope = props.scope;
    this.userId = props.userId;
    this.address = props.address;
    this.hostId = props.hostId;
    this.idempotencyKey = props.idempotencyKey;
  }
}
