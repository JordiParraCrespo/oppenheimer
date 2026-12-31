import { Inject, Injectable } from '@nestjs/common';
import type { HostId } from '@oppenheimer/shared';
import type { HostRepositoryPort } from '../../database/host.repository.port';
import { HOST_REPOSITORY } from '../../hosts.di-tokens';
import { seal } from '../../infrastructure/seal.util';
import type { HostKeyPort } from './host-key.port';

@Injectable()
export class HostKeyResolver implements HostKeyPort {
  constructor(
    @Inject(HOST_REPOSITORY)
    private readonly hosts: HostRepositoryPort,
  ) {}

  async publicKeyOf(hostId: HostId): Promise<string | null> {
    const found = await this.hosts.findOneByIdForMachine(hostId);
    if (found.isNone() || found.unwrap().isUnpaired) return null;
    return found.unwrap().publicKey;
  }

  async sealFor(hostId: HostId, plaintext: Uint8Array): Promise<string | null> {
    const publicKey = await this.publicKeyOf(hostId);
    return publicKey ? seal(publicKey, plaintext).toString('base64') : null;
  }
}
