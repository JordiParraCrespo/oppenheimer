import type { AccessScope } from '@oppenheimer/backend-authz';
import { QueryBase } from '@oppenheimer/backend-ddd';
import type { BotGroupChatLine } from '../../domain/bot-group-chat.policy';

/** A page of a room's lines, newest first, and who is answering now. */
export interface BotGroupChatLinesPage {
  newestFirst: BotGroupChatLine[];
  hasMore: boolean;
  workingBotIds: string[];
}

export class FindBotGroupChatLinesQuery extends QueryBase {
  readonly scope: AccessScope;
  readonly groupChatId: string;
  readonly before: string | null;
  readonly limit: number;

  constructor(props: {
    scope: AccessScope;
    groupChatId: string;
    before: string | null;
    limit: number;
  }) {
    super();
    this.scope = props.scope;
    this.groupChatId = props.groupChatId;
    this.before = props.before;
    this.limit = props.limit;
  }
}
