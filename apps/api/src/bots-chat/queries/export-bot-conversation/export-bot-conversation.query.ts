import type { AccessScope } from '@oppenheimer/backend-authz';
import { QueryBase } from '@oppenheimer/backend-ddd';
import type { BotId } from '@oppenheimer/shared';

export class ExportBotConversationQuery extends QueryBase {
  constructor(
    readonly scope: AccessScope,
    readonly botId: BotId,
  ) {
    super();
  }
}
