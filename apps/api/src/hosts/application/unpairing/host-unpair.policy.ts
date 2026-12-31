import type { Clock } from '@oppenheimer/backend-core';
import type { HostId } from '@oppenheimer/shared';
import type { Option } from 'oxide.ts';
import type { HostRepositoryPort } from '../../database/host.repository.port';
import type { HostEntity } from '../../domain/host.entity';
import { retryHostWrite } from '../host-write-retry.policy';

/** What an unpair found: the host it unpaired, one already unpaired, or none. */
export type HostUnpairOutcome = 'unpaired' | 'already-unpaired' | 'not-found';

/** Where an unpair writes, what dates it, and how it reads the host. */
interface HostUnpair {
  hosts: Pick<HostRepositoryPort, 'save'>;
  clock: Clock;
  /** Reads the host afresh, through the caller's scope or as the system. */
  load: () => Promise<Option<HostEntity>>;
  wipe?: boolean;
}

/**
 * One try at unpairing a host, the steps every path shares; the caller retries
 * it when the write is lost.
 *
 * **Idempotent.** A host already unpaired, by an earlier try or by the
 * machine's own uninstall winning the race, is left as it is, so
 * `HostUnpairedDomainEvent` is raised once. What a missing host means is the
 * caller's to answer. The clock is read on each try, so the timeline keeps the
 * order the writes landed in.
 */
export async function tryUnpairHost({
  hosts,
  clock,
  load,
  wipe = false,
}: HostUnpair): Promise<HostUnpairOutcome> {
  const found = await load();
  if (found.isNone()) return 'not-found';
  const host = found.unwrap();
  if (host.isUnpaired) return 'already-unpaired';
  host.unpair(clock.now().toDate(), { wipe });
  await hosts.save(host);
  return 'unpaired';
}

/**
 * Unpairs one host with `retryHostWrite`, so losing the write twice is
 * `HOSTS_009`. Deleting an account retries `tryUnpairHost` itself, since that
 * code's "someone else changed this host" reads wrong there.
 */
export async function unpairHost(
  hosts: HostUnpair['hosts'],
  clock: Clock,
  hostId: HostId,
  load: HostUnpair['load'],
  { wipe = false }: { wipe?: boolean } = {},
): Promise<HostUnpairOutcome> {
  return retryHostWrite(hostId, () => tryUnpairHost({ hosts, clock, load, wipe }));
}
