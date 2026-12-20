import type { AccessScope } from '@oppenheimer/backend-authz';
import { QueryBase } from '@oppenheimer/backend-ddd';
import type { BotApprovalStatus } from '@oppenheimer/shared';

export class FindBotApprovalsQuery extends QueryBase {
  constructor(
    readonly scope: AccessScope,
    readonly botId: string,
    readonly status: BotApprovalStatus | undefined,
    readonly limit: number,
    /** The previous page's `meta.nextCursor`, as the client sent it. */
    readonly cursor?: string,
  ) {
    super();
  }
}
