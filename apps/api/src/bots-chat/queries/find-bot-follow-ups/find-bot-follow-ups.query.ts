import type { AccessScope } from '@oppenheimer/backend-authz';
import { QueryBase } from '@oppenheimer/backend-ddd';
import type { BotFollowUpStatus, BotId } from '@oppenheimer/shared';

export class FindBotFollowUpsQuery extends QueryBase {
  constructor(
    readonly scope: AccessScope,
    readonly botId: BotId,
    readonly status: BotFollowUpStatus | undefined,
    readonly limit: number,
    /** The previous page's `meta.nextCursor`, as the client sent it. */
    readonly cursor?: string,
  ) {
    super();
  }
}
