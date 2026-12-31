import { Duration, FakeClock, Time } from '@oppenheimer/backend-core';
import type { HostFactsDto } from '@oppenheimer/shared';
import { None, Some } from 'oxide.ts';
import { describe, expect, it, vi } from 'vitest';
import { testId } from '../../../__tests__/ids.spec-support';
import { credentialOwnerFake } from '../../../auth/__tests__/auth-ports.spec-support';
import { pairedHost } from '../../__tests__/host-rows.spec-support';
import {
  hostMetadataRepositoryFake,
  hostRepositoryFake,
} from '../../__tests__/hosts-ports.spec-support';
import type { HostMetadataRepositoryPort } from '../../database/host-metadata.repository.port';
import type { HostProps } from '../../domain/host.entity';
import type { HostNetwork } from '../../domain/inventory/host-metadata.types';
import type { IpGeolocationPort } from '../../infrastructure/ip-geolocation.port';
import { HostPresenceResolver, OWNER_RECHECK_MS } from '../presence/host-presence.resolver';

const NOW = new Date('2026-12-01T10:00:00Z');

const facts = {
  platform: 'ubuntu',
  arch: 'amd64',
  hostname: 'optimus',
  user: 'jordi',
  home: '/home/jordi',
  root: false,
  tools: [],
  workspacePath: '',
  diskFreeBytes: 42,
  runnerVersion: '0.14.2',
} satisfies HostFactsDto;

/** The network a host reached the control plane from, as its row reads. */
function networkIn(countryCode: string, asn: number): HostNetwork {
  return {
    id: 'n',
    ip: '198.51.100.9',
    countryCode,
    region: null,
    city: null,
    asn,
    asnOrg: null,
    firstSeenAt: new Date(),
    lastSeenAt: new Date(),
  };
}

function setup(props: Partial<HostProps> | null) {
  const host = props && pairedHost(testId('host-1'), { ownerUserId: testId('jordi'), ...props });
  const hosts = hostRepositoryFake({
    findOneByIdForMachine: async () => (host ? Some(host) : None),
  });
  const metadata = hostMetadataRepositoryFake({
    // The statement answers the pairing check: a host the row belongs to and
    // that is still paired is the only one it writes for.
    recordVitalsIfPaired: vi.fn().mockResolvedValue(host !== null && !host.isUnpaired),
    recordInventory: vi.fn().mockResolvedValue([]),
    recordNetwork: async () => Some({ network: networkIn('ES', 3352), movedFrom: null }),
  });
  const geolocation = {
    lookup: vi.fn<IpGeolocationPort['lookup']>().mockResolvedValue({
      countryCode: null,
      region: null,
      city: null,
      asn: null,
      asnOrg: null,
    }),
  };
  const owners = { findActiveOwner: vi.fn().mockResolvedValue({ id: 'jordi' }) };
  const clock = new FakeClock(Time.fromDate(NOW));
  return {
    clock,
    hosts,
    metadata,
    geolocation,
    owners,
    resolver: new HostPresenceResolver(
      hosts,
      metadata,
      geolocation,
      credentialOwnerFake(owners),
      clock,
    ),
  };
}

describe('HostPresenceResolver', () => {
  it('writes the live numbers to presence and the facts to the inventory', async () => {
    const { metadata, resolver } = setup({});

    await expect(
      resolver.observe(testId('host-1'), {
        facts,
        channel: 'stable',
        loadAverage: 1.5,
        roundTripMillis: 41,
      }),
    ).resolves.toBe('recorded');

    expect(metadata.recordVitalsIfPaired).toHaveBeenCalledWith(
      'host-1',
      expect.objectContaining({ loadAverage: 1.5, roundTripMillis: 41, diskFreeBytes: 42 }),
      NOW,
    );
    expect(metadata.recordInventory).toHaveBeenCalledWith(
      'host-1',
      expect.objectContaining({ channel: 'stable', runnerVersion: '0.14.2' }),
      NOW,
    );
  });

  it('asks the one statement whether the host is paired, and the host row only for its owner, once', async () => {
    const { clock, hosts, metadata, owners, resolver } = setup({});
    await resolver.observe(testId('host-1'), { facts });
    clock.advance(Duration.seconds(15));
    await resolver.observe(testId('host-1'), { facts });
    clock.advance(Duration.seconds(15));
    await resolver.observe(testId('host-1'), { facts });
    expect(metadata.recordVitalsIfPaired).toHaveBeenCalledTimes(3);
    expect(owners.findActiveOwner).toHaveBeenCalledTimes(1);

    // The minute's re-check asks about the owner it remembers, without the row.
    clock.advance(Duration.minutes(1));
    await resolver.observe(testId('host-1'), { facts });
    expect(owners.findActiveOwner).toHaveBeenCalledTimes(2);
    expect(hosts.findOneByIdForMachine).toHaveBeenCalledTimes(1);
  });

  it('ignores an unpaired host rather than resurrecting it', async () => {
    const { metadata, resolver } = setup({ unpairedAt: new Date('2026-09-20T10:00:00Z') });
    await expect(resolver.observe(testId('host-1'), { facts })).resolves.toBe('unpaired');
    expect(metadata.recordInventory).not.toHaveBeenCalled();
  });

  it('answers unpaired from the statement once the owner is known', async () => {
    const { metadata, resolver } = setup({});
    await resolver.observe(testId('host-1'), { facts });
    vi.mocked(metadata.recordVitalsIfPaired).mockResolvedValue(false);
    await expect(resolver.observe(testId('host-1'), { facts })).resolves.toBe('unpaired');
  });

  it('ignores a host it does not know', async () => {
    const { metadata, resolver } = setup(null);
    await expect(resolver.observe(testId('host-1'), { facts })).resolves.toBe('unpaired');
    expect(metadata.recordInventory).not.toHaveBeenCalled();
  });

  it('skips the inventory on a heartbeat that reports what this process last recorded', async () => {
    const { metadata, resolver } = setup({});
    await resolver.observe(testId('host-1'), { facts, channel: 'stable' });
    await resolver.observe(testId('host-1'), { facts, channel: 'stable' });
    // A beat that names no channel keeps the one on file, so it is unchanged too.
    await resolver.observe(testId('host-1'), { facts });
    expect(metadata.recordVitalsIfPaired).toHaveBeenCalledTimes(3);
    expect(metadata.recordInventory).toHaveBeenCalledTimes(1);
  });

  it('records the inventory again when the facts or the channel move', async () => {
    const { metadata, resolver } = setup({});
    await resolver.observe(testId('host-1'), { facts, channel: 'stable' });
    await resolver.observe(testId('host-1'), { facts, channel: 'beta' });
    await resolver.observe(testId('host-1'), { facts: { ...facts, runnerVersion: '0.15.0' } });
    expect(metadata.recordInventory).toHaveBeenCalledTimes(3);
  });

  it('always reads the inventory on a hello, whatever this process remembers', async () => {
    const { metadata, resolver } = setup({});
    await resolver.observe(testId('host-1'), { facts });
    await resolver.observe(testId('host-1'), { facts, connectedAt: new Date() });
    expect(metadata.recordInventory).toHaveBeenCalledTimes(2);
  });

  it('refuses, without recording, a host whose owner may not act', async () => {
    const { metadata, owners, resolver } = setup({});
    owners.findActiveOwner.mockResolvedValue(null);

    await expect(resolver.observe(testId('host-1'), { facts })).resolves.toBe('owner_refused');
    expect(owners.findActiveOwner).toHaveBeenCalledWith('jordi');
    expect(metadata.recordVitalsIfPaired).not.toHaveBeenCalled();
  });

  it('notices a ban on an open link within a minute of heartbeats, and on any hello', async () => {
    const { clock, owners, resolver } = setup({});
    await resolver.observe(testId('host-1'), { facts });
    owners.findActiveOwner.mockResolvedValue(null);

    clock.advance(Duration.seconds(30));
    await expect(resolver.observe(testId('host-1'), { facts })).resolves.toBe('recorded');
    clock.advance(Duration.milliseconds(OWNER_RECHECK_MS - 30_000));
    await expect(resolver.observe(testId('host-1'), { facts })).resolves.toBe('owner_refused');

    owners.findActiveOwner.mockResolvedValue({ id: 'jordi' });
    clock.advance(Duration.seconds(1));
    await resolver.observe(testId('host-1'), { facts });
    owners.findActiveOwner.mockResolvedValue(null);
    clock.advance(Duration.seconds(1));
    await expect(
      resolver.observe(testId('host-1'), { facts, connectedAt: clock.now().toDate() }),
    ).resolves.toBe('owner_refused');
  });

  it('records the address with where the database places it', async () => {
    const { metadata, geolocation, resolver } = setup({ name: 'optimus' });
    geolocation.lookup.mockResolvedValue({
      countryCode: 'ES',
      region: 'Madrid',
      city: 'Madrid',
      asn: 3352,
      asnOrg: 'Telefonica',
    });

    await resolver.connectedFrom(testId('host-1'), '195.235.113.3', NOW);

    expect(metadata.recordNetwork).toHaveBeenCalledWith(
      'host-1',
      expect.objectContaining({ ip: '195.235.113.3', countryCode: 'ES', asn: 3352 }),
      NOW,
      expect.any(Function),
    );
  });

  it('owes the owner a notice only for a move to another country or operator', async () => {
    const { metadata, resolver } = setup({ name: 'optimus' });
    await resolver.connectedFrom(testId('host-1'), '198.51.100.9', NOW);
    const eventsFor = vi.mocked(metadata.recordNetwork).mock.calls[0][3] as NonNullable<
      Parameters<HostMetadataRepositoryPort['recordNetwork']>[3]
    >;

    expect(eventsFor(networkIn('ES', 3352), networkIn('ES', 3352))).toEqual([]);
    const [notice] = eventsFor(networkIn('ES', 3352), networkIn('FR', 16276));
    expect(notice).toMatchObject({
      aggregateId: 'host-1',
      ownerUserId: 'jordi',
      hostName: 'optimus',
      to: { countryCode: 'FR', asn: 16276 },
    });
  });

  it('records nothing for an unpaired host', async () => {
    const { metadata, resolver } = setup({ unpairedAt: new Date('2026-09-20T10:00:00Z') });
    await resolver.connectedFrom(testId('host-1'), '198.51.100.9', NOW);
    expect(metadata.recordNetwork).not.toHaveBeenCalled();
  });
});
