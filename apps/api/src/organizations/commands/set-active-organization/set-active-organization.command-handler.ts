import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import type { OrganizationId } from '@oppenheimer/shared';
import type { OrganizationAuthPort } from '../../infrastructure/organization-auth.port';
import { ORGANIZATION_AUTH } from '../../organizations.di-tokens';
import { SetActiveOrganizationCommand } from './set-active-organization.command';

@CommandHandler(SetActiveOrganizationCommand)
export class SetActiveOrganizationCommandHandler
  implements ICommandHandler<SetActiveOrganizationCommand, OrganizationId>
{
  constructor(
    @Inject(ORGANIZATION_AUTH)
    private readonly organizations: OrganizationAuthPort,
  ) {}

  async execute(command: SetActiveOrganizationCommand): Promise<OrganizationId> {
    await this.organizations.setActive(command.headers, command.organizationId);
    return command.organizationId;
  }
}
