import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { requireOrganization } from '@oppenheimer/backend-authz';
import type { OrganizationId } from '@oppenheimer/shared';
import { AUTOMATION_SETTINGS_REPOSITORY } from '../../automations.di-tokens';
import type { AutomationSettingsRepositoryPort } from '../../database/automation-settings.repository.port';
import { UpdateAutomationSettingsCommand } from './update-automation-settings.command';

/**
 * The workspace's level of the limits. What it does not send is left as it
 * was: only what was sent is written, so a save made at the same moment that
 * changed another limit is not undone.
 */
@CommandHandler(UpdateAutomationSettingsCommand)
export class UpdateAutomationSettingsCommandHandler
  implements ICommandHandler<UpdateAutomationSettingsCommand, OrganizationId>
{
  constructor(
    @Inject(AUTOMATION_SETTINGS_REPOSITORY)
    private readonly settings: AutomationSettingsRepositoryPort,
  ) {}

  async execute(command: UpdateAutomationSettingsCommand): Promise<OrganizationId> {
    const organizationId = command.scope.organizationId;
    requireOrganization(organizationId);
    await this.settings.upsert(organizationId, command.input);
    return organizationId;
  }
}
