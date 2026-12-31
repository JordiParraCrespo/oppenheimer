import type { HostId } from '@oppenheimer/shared';
import { RUNNER_LINK_CLOSE_CODES, RUNNER_LINK_CLOSE_REASONS } from '@oppenheimer/shared/protocol';
import { describe, expect, it, vi } from 'vitest';
import { testId } from '../../__tests__/ids.spec-support';
import { linkRegistryFake } from '../../links/__tests__/links-ports.spec-support';
import { runnerLinkFake } from '../../links/__tests__/runner-link.spec-support';
import type { LinkRegistryPort, RunnerLink } from '../../links/application/link-registry.port';
import { HostUnpairedDomainEventHandler } from '../application/event-handlers/host-unpaired.domain-event-handler';

const HOST = testId<HostId>('d0c6e4f2-3041-4c5d-8e6f-70819203b4c5');

function registry(link: RunnerLink | undefined): LinkRegistryPort {
  return linkRegistryFake({ find: vi.fn(() => link) });
}

describe('HostUnpairedDomainEventHandler', () => {
  it('closes the unpaired host’s link with the terminal code', () => {
    const link = runnerLinkFake({ hostId: HOST, close: vi.fn() });
    new HostUnpairedDomainEventHandler(registry(link)).handle({ aggregateId: HOST, wipe: false });

    expect(link.close).toHaveBeenCalledWith(RUNNER_LINK_CLOSE_CODES.UNPAIRED, 'host unpaired');
  });

  it('says in the reason when the owner asked for the machine to be cleaned up', () => {
    const link = runnerLinkFake({ hostId: HOST, close: vi.fn() });
    new HostUnpairedDomainEventHandler(registry(link)).handle({ aggregateId: HOST, wipe: true });

    expect(link.close).toHaveBeenCalledWith(
      RUNNER_LINK_CLOSE_CODES.UNPAIRED,
      RUNNER_LINK_CLOSE_REASONS.WIPE,
    );
  });

  it('does nothing for a host with no link on this instance', () => {
    // A throw here would surface in whatever emitted the unpair.
    expect(() =>
      new HostUnpairedDomainEventHandler(registry(undefined)).handle({
        aggregateId: HOST,
        wipe: false,
      }),
    ).not.toThrow();
  });
});
