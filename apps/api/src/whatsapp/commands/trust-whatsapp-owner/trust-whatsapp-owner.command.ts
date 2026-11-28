import type { AccessScope } from '@oppenheimer/backend-authz';
import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';

/** The owner says the number that moved to another phone is still them (§7.5). */
export class TrustWhatsappOwnerCommand extends CommandBase {
  readonly scope: AccessScope;
  readonly accountId: string;

  constructor(props: CommandProps<TrustWhatsappOwnerCommand>) {
    super(props);
    this.scope = props.scope;
    this.accountId = props.accountId;
  }
}
