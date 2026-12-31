import type { HostId } from '@oppenheimer/shared';
import { testId } from '../../../__tests__/ids.spec-support';
import { runnerLinkFake } from '../../../links/__tests__/runner-link.spec-support';
import 'reflect-metadata';
import { hostSettingsSetSchema, type RunnerCapability } from '@oppenheimer/shared/protocol';
import { describe, expect, it, vi } from 'vitest';
import type { LinkRegistryPort } from '../../../links/application/link-registry.port';
import { InProcessLinkReplies } from '../../../links/infrastructure/in-process-link-replies.adapter';
import { RelayHostSettingsAdapter } from '../relay-host-settings.adapter';

/**
 * A host's preferences go only to a runner that named `host.preferences`.
 * What breaks if this regresses: an older runner, whose `host.settings.set`
 * ignores fields it does not know, answers as if the console's change had
 * been saved, and the console shows a setting the host never took.
 */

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

const preferences = {
  idleStop: '4h',
  agentUpdates: 'default' as const,
  whatsapp: 'off' as const,
  telegram: 'default' as const,
  deviceScreenWidth: 'default',
  releaseChannel: 'beta' as const,
  pinned: [],
  restarting: true,
};

describe('RelayHostSettingsAdapter, preferences', () => {
  it('refuses a preference change to a runner older than host.preferences, and sends nothing', async () => {
    const { adapter, link } = harness(['host.settings']);
    await expect(adapter.set(HOST, { idleStop: '4h' })).resolves.toEqual({ kind: 'not_supported' });
    await expect(adapter.set(HOST, { releaseChannel: 'beta' })).resolves.toEqual({
      kind: 'not_supported',
    });
    await expect(adapter.set(HOST, {}, { preferences: true })).resolves.toEqual({
      kind: 'not_supported',
    });
    expect(link.send).not.toHaveBeenCalled();
  });

  it('still sends a bot’s switch change to that runner', async () => {
    const { adapter, link } = harness(['host.settings']);
    void adapter.set(HOST, { browser: 'on' });
    expect(link.send).toHaveBeenCalledTimes(1);
  });

  it('sends the preferences to a runner that takes them, and answers with what it saved', async () => {
    const { adapter, link, replies } = harness(['host.settings', 'host.preferences']);
    const pending = adapter.set(HOST, { idleStop: '4h', whatsapp: 'off', releaseChannel: 'beta' });
    const sent = hostSettingsSetSchema.strict().parse(vi.mocked(link.send).mock.calls[0]?.[0]);
    expect(sent).toMatchObject({ idleStop: '4h', whatsapp: 'off', releaseChannel: 'beta' });

    replies.settle(HOST, {
      type: 'host.settings',
      commandId: sent.commandId,
      browser: 'off',
      computer: 'off',
      execMode: 'off',
      execAllow: [],
      preferences,
    });
    await expect(pending).resolves.toMatchObject({ kind: 'set', settings: { preferences } });
  });
});
