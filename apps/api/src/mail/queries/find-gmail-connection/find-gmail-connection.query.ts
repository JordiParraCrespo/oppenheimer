import type { AccessScope } from '@oppenheimer/backend-authz';
import { QueryBase } from '@oppenheimer/backend-ddd';
import type { GmailConnectionEntity } from '../../domain/gmail-connection.entity';

/** An account as it stood at `readAt`, which decides what its watch still says. */
export interface GmailConnectionView {
  connection: GmailConnectionEntity;
  readAt: Date;
}

export class FindGmailConnectionQuery extends QueryBase {
  readonly scope: AccessScope;
  readonly id: string;

  constructor(props: { scope: AccessScope; id: string }) {
    super();
    this.scope = props.scope;
    this.id = props.id;
  }
}
