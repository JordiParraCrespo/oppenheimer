import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { HostId } from '@oppenheimer/shared';
import { HOST_PREFERENCE_NAMES, type HostSettingsSetMessage } from '@oppenheimer/shared/protocol';
import type { LinkRegistryPort } from '../../links/application/link-registry.port';
import type { LinkRepliesPort } from '../../links/application/link-replies.port';
import { LINK_REGISTRY, LINK_REPLIES } from '../../links/links.di-tokens';
import type {
  HostSettingsChange,
  HostSettingsOutcome,
  HostSettingsPort,
} from '../application/settings/host-settings.port';

/** How long the runner has to write the files and answer. */
export const HOST_SETTINGS_REPLY_MS = 15_000;

/**
 * `HostSettingsPort` over the runner link: `host.settings.set`, then the
 * `host.settings` or `command.failed` that names it. Sent only to a runner
 * whose hello named `host.settings`; an older one would never answer.
 */
@Injectable()
export class RelayHostSettingsAdapter implements HostSettingsPort {
  constructor(
    @Inject(LINK_REGISTRY)
    private readonly links: LinkRegistryPort,
    @Inject(LINK_REPLIES)
    private readonly replies: LinkRepliesPort,
  ) {}

  async set(
    hostId: HostId,
    change: HostSettingsChange,
    options: { preferences?: boolean } = {},
  ): Promise<HostSettingsOutcome> {
    const link = this.links.find(hostId);
    if (!link) return { kind: 'host_offline' };
    if (!link.capabilities.includes('host.settings')) return { kind: 'not_supported' };
    // A runner without `host.preferences` would drop the fields and answer as
    // if they had been saved, so a change or a read of them is not sent at all.
    const preferences =
      options.preferences ||
      HOST_PREFERENCE_NAMES.some((name) => change[name] !== undefined) ||
      change.releaseChannel !== undefined;
    if (preferences && !link.capabilities.includes('host.preferences')) {
      return { kind: 'not_supported' };
    }
    // An older runner would answer without having written the switch.
    if (change.remoteControl && !link.capabilities.includes('host.remote-control')) {
      return { kind: 'not_supported' };
    }

    const message: HostSettingsSetMessage = {
      type: 'host.settings.set',
      commandId: randomUUID(),
      ...change,
    };
    // Waiting before sending, so an answer faster than this line cannot be missed.
    const pending = this.replies.expect(hostId, message.commandId, HOST_SETTINGS_REPLY_MS);
    if (!link.send(message)) {
      pending.cancel();
      return { kind: 'host_offline' };
    }
    const reply = await pending.reply;
    if (!reply) return { kind: 'timed_out' };
    if (reply.type === 'command.failed') {
      return { kind: 'failed', code: reply.code, detail: reply.detail };
    }
    if (reply.type !== 'host.settings') return { kind: 'failed', code: 'UNEXPECTED_REPLY' };
    const { type: _type, commandId: _commandId, ...settings } = reply;
    return { kind: 'set', settings };
  }
}
