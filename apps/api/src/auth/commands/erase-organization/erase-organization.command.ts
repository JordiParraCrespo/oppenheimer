import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';
import type { OrganizationId } from '@oppenheimer/shared';

/** `held`: nothing was deleted, because sessions still keep the organization. */
export type EraseOrganizationOutcome = 'erased' | 'held';

/**
 * Better Auth has let someone delete an organization and is about to; delete
 * the row, and everything that goes with it, first. Raised by Better Auth's
 * hook (`organization-delete-hook.util.ts`); no route does.
 */
export class EraseOrganizationCommand extends CommandBase {
  readonly organizationId: OrganizationId;

  constructor(props: CommandProps<EraseOrganizationCommand>) {
    super(props);
    this.organizationId = props.organizationId;
  }
}
