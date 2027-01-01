/**
 * What the account's "Show sessions in the Claude app" sends to which host:
 * the owner's value at a hello, every paired host on a change. The link
 * itself (`host.settings.set`, the capability gate) is the relay adapter's,
 * and the runner's side is `link_settings_test.go`.
 */

import type { HostId } from '@oppenheimer/shared';
import { None, Some } from 'oxide.ts';
import { describe, expect, it, vi } from 'vitest';
import { testId } from '../../__tests__/ids.spec-support';
import { claudeRemoteControlLookupFake } from '../../profile/__tests__/profile-ports.spec-support';
import { HostRemoteControlResolver } from '../application/settings/host-remote-control.resolver';
import type { HostRepositoryPort } from '../database/host.repository.port';
import type { HostEntity } from '../domain/host.entity';
import { pairedHost } from './host-rows.spec-support';
import { hostRepositoryFake, hostSettingsFake } from './hosts-ports.spec-support';

const host = (id: HostId, unpairedAt: Date | null = null) => pairedHost(id, { unpairedAt });

function harness(options: { hosts: HostEntity[]; remoteControl: boolean | null }) {
  const hosts: Pick<HostRepositoryPort, 'findOneByIdForMachine' | 'findOwnedBySystem'> = {
    findOneByIdForMachine: vi.fn(async (id: string) => {
      const found = options.hosts.find((h) => h.id === id);
      return found ? Some(found) : None;
    }),
    findOwnedBySystem: vi.fn(async () => options.hosts),
  };
  const switches = claudeRemoteControlLookupFake({
    findClaudeRemoteControl: async () =>
      options.remoteControl === null ? None : Some(options.remoteControl),
  });
  const hostSettings = hostSettingsFake({ set: async () => ({ kind: 'host_offline' }) });
  const resolver = new HostRemoteControlResolver(hostRepositoryFake(hosts), switches, hostSettings);
  return { resolver, hostSettings };
}

describe('HostRemoteControlResolver', () => {
  // A host that reconnects after the switch changed catches up at its hello;
  // without it, a host offline when the person flipped it would keep the old
  // value until the next change.
  it('sends a connecting host what its owner’s switch says now', async () => {
    const { resolver, hostSettings } = harness({
      hosts: [host(testId('h1'))],
      remoteControl: true,
    });

    await resolver.sendToHost(testId('h1'));

    expect(hostSettings.set).toHaveBeenCalledWith('h1', { remoteControl: 'on' });
  });

  // An account that never saved a preference has no row; its hosts are told
  // off, so a host whose file was left on (an earlier `runner remote-control
  // on`) follows the account.
  it('sends off for an account that never saved its settings', async () => {
    const { resolver, hostSettings } = harness({
      hosts: [host(testId('h1'))],
      remoteControl: null,
    });

    await resolver.sendToHost(testId('h1'));

    expect(hostSettings.set).toHaveBeenCalledWith('h1', { remoteControl: 'off' });
  });

  it('sends a change to every paired host of the owner and none to an unpaired one', async () => {
    const { resolver, hostSettings } = harness({
      hosts: [host(testId('h1')), host(testId('h2')), host(testId('gone'), new Date('2026-11-01'))],
      remoteControl: true,
    });

    await resolver.sendToOwner(testId('owner-1'));

    expect(hostSettings.set).toHaveBeenCalledTimes(2);
    expect(hostSettings.set).toHaveBeenCalledWith('h1', { remoteControl: 'on' });
    expect(hostSettings.set).toHaveBeenCalledWith('h2', { remoteControl: 'on' });
  });

  // The outbox delivers at least once and in no order: a retried "turned on"
  // delivered after the person turned it off again must send off, or the
  // hosts end up on while the account reads off until their next hello.
  it('sends what the switch says now, not what the change carried', async () => {
    const { resolver, hostSettings } = harness({
      hosts: [host(testId('h1'))],
      remoteControl: false,
    });

    await resolver.sendToOwner(testId('owner-1'));

    expect(hostSettings.set).toHaveBeenCalledWith('h1', { remoteControl: 'off' });
  });

  // What breaks this: the hosts read only once the switch has answered.
  it('reads the switch and the hosts together', async () => {
    const answer = Promise.withResolvers<void>();
    const switches = claudeRemoteControlLookupFake({
      findClaudeRemoteControl: async () => {
        await answer.promise;
        return Some(true);
      },
    });
    const hosts = hostRepositoryFake({ findOwnedBySystem: async () => [host(testId('h1'))] });
    const hostSettings = hostSettingsFake({ set: async () => ({ kind: 'host_offline' }) });
    const sending = new HostRemoteControlResolver(hosts, switches, hostSettings).sendToOwner(
      testId('owner-1'),
    );
    expect(hosts.findOwnedBySystem).toHaveBeenCalledOnce();

    answer.resolve();
    await sending;
    expect(hostSettings.set).toHaveBeenCalledWith('h1', { remoteControl: 'on' });
  });

  it('sends nothing to a host that is unpaired or unknown', async () => {
    const { resolver, hostSettings } = harness({
      hosts: [host(testId('gone'), new Date('2026-11-01'))],
      remoteControl: true,
    });

    await resolver.sendToHost(testId('gone'));
    await resolver.sendToHost(testId('never-paired'));

    expect(hostSettings.set).not.toHaveBeenCalled();
  });
});
