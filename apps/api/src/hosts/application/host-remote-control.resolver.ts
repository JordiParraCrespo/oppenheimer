import { Inject, Injectable, Logger } from '@nestjs/common';
import type { UserSettingsRepositoryPort } from '../../profile/database/user-settings.repository.port';
import { USER_SETTINGS_REPOSITORY } from '../../profile/profile.di-tokens';
import type { HostSettingsPort } from '../../sessions/application/host-settings.port';
import { HOST_SETTINGS } from '../../sessions/sessions.di-tokens';
import type { HostRepositoryPort } from '../database/host.repository.port';
import { HOST_REPOSITORY } from '../hosts.di-tokens';
import type { HostRemoteControlPort } from './host-remote-control.port';

/** `HostRemoteControlPort` over the owner's settings and the link's `host.settings.set`. */
@Injectable()
export class HostRemoteControlResolver implements HostRemoteControlPort {
  private readonly logger = new Logger(HostRemoteControlResolver.name);

  constructor(
    @Inject(HOST_REPOSITORY)
    private readonly hosts: HostRepositoryPort,
    @Inject(USER_SETTINGS_REPOSITORY)
    private readonly settings: UserSettingsRepositoryPort,
    @Inject(HOST_SETTINGS)
    private readonly hostSettings: HostSettingsPort,
  ) {}

  async sendToHost(hostId: string): Promise<void> {
    const host = await this.hosts.findOneByIdForMachine(hostId);
    if (host.isNone() || host.unwrap().unpairedAt) return;
    const enabled = await this.switchOf(host.unwrap().ownerUserId);
    await this.send(hostId, enabled);
  }

  async sendToOwner(ownerUserId: string): Promise<void> {
    const enabled = await this.switchOf(ownerUserId);
    const hosts = await this.hosts.findOwnedBySystem(ownerUserId);
    // One host's slow answer does not hold back the others'.
    await Promise.all(
      hosts.filter((host) => !host.unpairedAt).map((host) => this.send(host.id, enabled)),
    );
  }

  /** The owner's switch as saved now; off for an account that never saved its settings. */
  private async switchOf(ownerUserId: string): Promise<boolean> {
    const settings = await this.settings.findOneById(ownerUserId);
    return settings.isSome() && settings.unwrap().claudeRemoteControl;
  }

  private async send(hostId: string, enabled: boolean): Promise<void> {
    const outcome = await this.hostSettings.set(hostId, { remoteControl: enabled ? 'on' : 'off' });
    if (outcome.kind === 'set' || outcome.kind === 'host_offline') return;
    this.logger.warn({
      message: 'a host did not take the account’s remote control switch',
      hostId,
      enabled,
      outcome: outcome.kind,
      code: outcome.kind === 'failed' ? outcome.code : undefined,
    });
  }
}
