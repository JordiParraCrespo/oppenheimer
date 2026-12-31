import type { AccessScope } from '@oppenheimer/backend-authz';
import { QueryBase } from '@oppenheimer/backend-ddd';
import type { BotId } from '@oppenheimer/shared';

export class ReadBotAttachmentQuery extends QueryBase {
  constructor(
    readonly scope: AccessScope,
    readonly botId: BotId,
    readonly attachmentId: string,
  ) {
    super();
  }
}
