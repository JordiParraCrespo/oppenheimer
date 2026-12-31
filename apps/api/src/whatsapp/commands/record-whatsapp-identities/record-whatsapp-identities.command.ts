import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';
import type { HostId } from '@oppenheimer/shared';
import type { WhatsappIdentityChange } from '@oppenheimer/shared/protocol';

/** A host's `whatsapp.identities`, as its link received it. The relay dispatches it. */
export class RecordWhatsappIdentitiesCommand extends CommandBase {
  readonly hostId: HostId;
  readonly changes: WhatsappIdentityChange[];

  constructor(props: CommandProps<RecordWhatsappIdentitiesCommand>) {
    super(props);
    this.hostId = props.hostId;
    this.changes = props.changes;
  }
}
