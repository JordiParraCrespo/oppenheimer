import { Inject, Injectable } from '@nestjs/common';
import type { AccessScope } from '@oppenheimer/backend-authz';
import type { HostId } from '@oppenheimer/shared';
import type { HostRepositoryPort } from '../../database/host.repository.port';
import { probedToolsOf } from '../../domain/inventory/host-tools.policy';
import { HOST_REPOSITORY } from '../../hosts.di-tokens';
import { HostNotFoundError } from '../host-errors.factory';
import type { HostAccessPort, UsableHost } from './host-access.port';

/**
 * The scoped read is the same predicate a listing uses, so a host a caller
 * cannot see is a host they cannot name either.
 */
@Injectable()
export class HostAccessResolver implements HostAccessPort {
  constructor(
    @Inject(HOST_REPOSITORY)
    private readonly hosts: HostRepositoryPort,
  ) {}

  async assertUsable(scope: AccessScope, hostId: HostId): Promise<UsableHost> {
    const found = await this.hosts.findOneById(scope, hostId);
    if (found.isNone() || found.unwrap().isUnpaired) {
      throw new HostNotFoundError({ detail: `No usable host with id ${hostId}` });
    }
    return { probedTools: probedToolsOf(found.unwrap().capabilities) };
  }

  async isRemoved(scope: AccessScope, hostId: HostId): Promise<boolean> {
    const found = await this.hosts.findOneById(scope, hostId);
    return found.isSome() && found.unwrap().isUnpaired;
  }
}
