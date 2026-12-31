import { describe, expect, it, vi } from 'vitest';
import { testId } from '../../__tests__/ids.spec-support';
import { linkRegistryFake } from '../../links/__tests__/links-ports.spec-support';
import { runnerLinkFake } from '../../links/__tests__/runner-link.spec-support';
import type { LinkRegistryPort } from '../../links/application/link-registry.port';
import { HostReadResolver } from '../application/overview/host-read.resolver';
import { HostUsageRegistry } from '../application/overview/host-usage.registry';
import { presenceOf } from './host-rows.spec-support';

/**
 * The host read: the usage registry's counts, and what each runner's live link
 * in this process said it takes. The cloud decision on top is
 * `host-cloud.policy.spec.ts`.
 */
describe('HostReadResolver', () => {
  it("carries what a host's live link said it takes, and nothing for a host with no link here", async () => {
    const usage = new HostUsageRegistry();
    usage.register({ countRunningSessions: vi.fn(async () => new Map([['a', 1]])) });
    const links: Pick<LinkRegistryPort, 'find'> = {
      find: (hostId) =>
        hostId === 'a' ? runnerLinkFake({ capabilities: ['session.cloud'] }) : undefined,
    };

    const reads = await new HostReadResolver(usage, linkRegistryFake(links)).read([
      presenceOf(testId('a')),
      presenceOf(testId('b')),
    ]);

    expect(
      reads.map(({ runningSessions, liveCapabilities }) => ({ runningSessions, liveCapabilities })),
    ).toEqual([
      { runningSessions: 1, liveCapabilities: ['session.cloud'] },
      { runningSessions: 0, liveCapabilities: null },
    ]);
  });
});
