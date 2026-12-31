import type { HostId } from '@oppenheimer/shared';
import { testId } from '../../../__tests__/ids.spec-support';

/**
 * The link half of a host's switches: which runner is sent what. What the
 * runner writes is `link_settings_test.go`; who sends the account's Remote
 * Control switch is the hosts module's resolver.
 */
import { runnerLinkFake } from '../../../links/__tests__/runner-link.spec-support';
import 'reflect-metadata';
import { hostSettingsSetSchema, type RunnerCapability } from '@oppenheimer/shared/protocol';
import { describe, expect, it, vi } from 'vitest';
import type { LinkRegistryPort } from '../../../links/application/link-registry.port';
import { InProcessLinkReplies } from '../../../links/infrastructure/in-process-link-replies.adapter';
import { RelayHostSettingsAdapter } from '../relay-host-settings.adapter';

const HOST = testId<HostId>('d0c6e4f2-3041-4c5d-8e6f-70819203b4c5');

function harness(capabilities: RunnerCapability[]) {
  const link = runnerLinkFake({
    hostId: HOST,
    capabilities,
    send: vi.fn().mockReturnValue(true),
  });
  const links: LinkRegistryPort = {
    register: vi.fn(),
    unregister: vi.fn(),
    nextEpoch: vi.fn(),
    find: vi.fn().mockReturnValue(link),
  };
  const replies = new InProcessLinkReplies();
  return { link, replies, adapter: new RelayHostSettingsAdapter(links, replies) };
}

describe('RelayHostSettingsAdapter', () => {
  // A runner from before `host.remote-control` takes `host.settings.set`,
  // ignores the field it does not know and answers as if it had been set:
  // the account's switch would read as applied on a host that never wrote it.
  it('sends remoteControl only to a runner that names host.remote-control', async () => {
    const old = harness(['host.settings']);
    await expect(old.adapter.set(HOST, { remoteControl: 'on' })).resolves.toEqual({
      kind: 'not_supported',
    });
    expect(old.link.send).not.toHaveBeenCalled();

    const current = harness(['host.settings', 'host.remote-control']);
    const pending = current.adapter.set(HOST, { remoteControl: 'on' });
    const sent = hostSettingsSetSchema
      .strict()
      .parse(vi.mocked(current.link.send).mock.calls[0]?.[0]);
    expect(sent.remoteControl).toBe('on');
    current.replies.settle(HOST, {
      type: 'host.settings',
      commandId: sent.commandId,
      browser: 'off',
      computer: 'off',
      execMode: 'off',
      execAllow: [],
      remoteControl: 'on',
    });
    await expect(pending).resolves.toMatchObject({
      kind: 'set',
      settings: { remoteControl: 'on' },
    });
  });
});
