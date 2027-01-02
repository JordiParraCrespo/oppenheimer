import { Inject, Injectable, Logger } from '@nestjs/common';
import type { HostId, UserId } from '@oppenheimer/shared';
import type { ClaudeRemoteControlLookupPort } from '../../../profile/application/claude-remote-control-lookup.port';
import { CLAUDE_REMOTE_CONTROL_LOOKUP } from '../../../profile/profile.di-tokens';
import type { HostRepositoryPort } from '../../database/host.repository.port';
import { HOST_REPOSITORY, HOST_SETTINGS } from '../../hosts.di-tokens';
import type { HostRemoteControlPort } from './host-remote-control.port';
import type { HostSettingsPort } from './host-settings.port';

/** `HostRemoteControlPort` over the owner's settings and the link's `host.settings.set`. */
@Injectable()
export class HostRemoteControlResolver implements HostRemoteControlPort {
  private readonly logger = new Logger(HostRemoteControlResolver.name);

  constructor(
    @Inject(HOST_REPOSITORY)
    private readonly hosts: HostRepositoryPort,
    @Inject(CLAUDE_REMOTE_CONTROL_LOOKUP)
    private readonly switches: ClaudeRemoteControlLookupPort,
    @Inject(HOST_SETTINGS)
    private readonly hostSettings: HostSettingsPort,
  ) {}

  async sendToHost(hostId: HostId): Promise<void> {
    const host = await this.hosts.findOneByIdForMachine(hostId);
    if (host.isNone() || host.unwrap().unpairedAt) return;
    const enabled = await this.switchOf(host.unwrap().ownerUserId);
    await this.send(hostId, enabled);
  }

  async sendToOwner(ownerUserId: UserId): Promise<void> {
    const [enabled, hosts] = await Promise.all([
      this.switchOf(ownerUserId),
      this.hosts.findOwnedBySystem(ownerUserId),
    ]);
    // One host's slow answer does not hold back the others'.
    await Promise.all(
      hosts.filter((host) => !host.unpairedAt).map((host) => this.send(host.id, enabled)),
    );
  }

  /** The owner's switch as saved now; off for an account that never saved its settings. */
  private async switchOf(ownerUserId: UserId): Promise<boolean> {
    const saved = await this.switches.findClaudeRemoteControl(ownerUserId);
    return saved.unwrapOr(false);
  }

  private async send(hostId: HostId, enabled: boolean): Promise<void> {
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
