import type { AccessScope } from '@oppenheimer/backend-authz';
import { QueryBase } from '@oppenheimer/backend-ddd';
import type { FindWhatsappChatRoutesDto } from '@oppenheimer/shared';

/** One page of a number's chats, narrowed by kind, who answers and words, with who answers each. */
export class FindWhatsappChatRoutesQuery extends QueryBase {
  readonly scope: AccessScope;
  readonly accountId: string;
  readonly request: FindWhatsappChatRoutesDto;

  constructor(props: {
    scope: AccessScope;
    accountId: string;
    request: FindWhatsappChatRoutesDto;
  }) {
    super();
    this.scope = props.scope;
    this.accountId = props.accountId;
    this.request = props.request;
  }
}
