import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import type { HostPreferencesDto } from '@oppenheimer/shared';
import type { HostAccessPort } from '../../../hosts/application/host-access.port';
import { HOST_ACCESS } from '../../../hosts/hosts.di-tokens';
import { preferencesOrThrow } from '../../application/host-preferences.policy';
import type { HostSettingsPort } from '../../application/host-settings.port';
import { HOST_SETTINGS } from '../../sessions.di-tokens';
import { UpdateHostPreferencesCommand } from './update-host-preferences.command';

/**
 * Settings → Hosts, a host's Settings: the change goes down the link and the
 * runner saves it in its config.json, then restarts to apply it. The
 * preferences live on the host, not in a row here, so the answer is the
 * runner's own, which no later query could read back: `restarting` is about
 * this change.
 */
@CommandHandler(UpdateHostPreferencesCommand)
export class UpdateHostPreferencesCommandHandler
  implements ICommandHandler<UpdateHostPreferencesCommand, HostPreferencesDto>
{
  constructor(
    @Inject(HOST_ACCESS) private readonly hosts: HostAccessPort,
    @Inject(HOST_SETTINGS) private readonly settings: HostSettingsPort,
  ) {}

  async execute({
    scope,
    hostId,
    change,
  }: UpdateHostPreferencesCommand): Promise<HostPreferencesDto> {
    await this.hosts.assertUsable(scope, hostId);
    const outcome = await this.settings.set(hostId, change, { preferences: true });
    return preferencesOrThrow(outcome, hostId);
  }
}
