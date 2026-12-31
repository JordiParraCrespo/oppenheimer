import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import type { OrganizationErasurePort } from '../../application/organization-erasure.port';
import { ORGANIZATION_ERASURE } from '../../auth.di-tokens';
import {
  EraseOrganizationCommand,
  type EraseOrganizationOutcome,
} from './erase-organization.command';

/** Has the module that owns the organization delete it, and says whether it went. */
@CommandHandler(EraseOrganizationCommand)
export class EraseOrganizationCommandHandler
  implements ICommandHandler<EraseOrganizationCommand, EraseOrganizationOutcome>
{
  constructor(
    @Inject(ORGANIZATION_ERASURE)
    private readonly organizations: OrganizationErasurePort,
  ) {}

  async execute(command: EraseOrganizationCommand): Promise<EraseOrganizationOutcome> {
    const erased = await this.organizations.eraseUnlessHeld(command.organizationId);
    return erased ? 'erased' : 'held';
  }
}
