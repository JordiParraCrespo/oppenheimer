import type { AccessScope } from '@oppenheimer/backend-authz';
import type { GmailConnectionEntity } from '../../../mail/domain/gmail-connection.entity';

/** The owner's Gmail accounts, as a tool's call names them. */
export interface BotMailAccountsPort {
  all(owner: AccessScope): Promise<GmailConnectionEntity[]>;
  /** The accounts a call names, or every active one when it names none. */
  choose(owner: AccessScope, wanted: string | undefined): Promise<GmailConnectionEntity[]>;
  /** One account by its id, its address or its name, ignoring case; refused when none matches. */
  one(owner: AccessScope, wanted: string): Promise<GmailConnectionEntity>;
}
