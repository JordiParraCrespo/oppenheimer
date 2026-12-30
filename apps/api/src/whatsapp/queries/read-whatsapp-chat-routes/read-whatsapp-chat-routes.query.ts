import type { AccessScope } from '@oppenheimer/backend-authz';
import { QueryBase } from '@oppenheimer/backend-ddd';

/** Some of a number's chats, by id, as Settings lists them: what a change of who answers answers. */
export class ReadWhatsappChatRoutesQuery extends QueryBase {
  readonly scope: AccessScope;
  readonly accountId: string;
  readonly chatIds: readonly string[];

  constructor(props: { scope: AccessScope; accountId: string; chatIds: readonly string[] }) {
    super();
    this.scope = props.scope;
    this.accountId = props.accountId;
    this.chatIds = props.chatIds;
  }
}
