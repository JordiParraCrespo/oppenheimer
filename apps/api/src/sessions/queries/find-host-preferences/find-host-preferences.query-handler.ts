import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import type { HostPreferencesDto } from '@oppenheimer/shared';
import type { HostAccessPort } from '../../../hosts/application/host-access.port';
import { HOST_ACCESS } from '../../../hosts/hosts.di-tokens';
import { preferencesOrThrow } from '../../application/host-preferences.policy';
import type { HostSettingsPort } from '../../application/host-settings.port';
import { HOST_SETTINGS } from '../../sessions.di-tokens';
import { FindHostPreferencesQuery } from './find-host-preferences.query';

/**
 * A host's preferences, asked of its runner now: an empty `host.settings.set`
 * changes nothing and answers what is in effect. The host is checked first
 * with the check a session's create makes, so only its owner reads them.
 */
@QueryHandler(FindHostPreferencesQuery)
export class FindHostPreferencesQueryHandler
  implements IQueryHandler<FindHostPreferencesQuery, HostPreferencesDto>
{
  constructor(
    @Inject(HOST_ACCESS) private readonly hosts: HostAccessPort,
    @Inject(HOST_SETTINGS) private readonly settings: HostSettingsPort,
  ) {}

  async execute({ scope, hostId }: FindHostPreferencesQuery): Promise<HostPreferencesDto> {
    await this.hosts.assertUsable(scope, hostId);
    const outcome = await this.settings.set(hostId, {}, { preferences: true });
    return preferencesOrThrow(outcome, hostId);
  }
}
