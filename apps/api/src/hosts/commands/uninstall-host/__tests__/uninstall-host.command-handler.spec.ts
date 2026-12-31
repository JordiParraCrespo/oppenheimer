import { FakeClock, Time } from '@oppenheimer/backend-core';
import { VersionConflictException } from '@oppenheimer/backend-ddd';
import { None, Some } from 'oxide.ts';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { testId } from '../../../../__tests__/ids.spec-support';
import { hostRepositoryFake } from '../../../__tests__/hosts-ports.spec-support';
import type { HostRepositoryPort } from '../../../database/host.repository.port';
import { HostEntity } from '../../../domain/host.entity';
import { UninstallHostCommand } from '../uninstall-host.command';
import { UninstallHostCommandHandler } from '../uninstall-host.command-handler';

const NOW = new Date('2026-12-01T10:00:00Z');

function host(unpairedAt: Date | null = null) {
  return HostEntity.create({
    id: testId('host-1'),
    props: {
      ownerUserId: testId('jordi'),
      name: 'Dev box',
      hostname: null,
      os: null,
      arch: null,
      runnerVersion: null,
      capabilities: null,
      publicKey: 'a'.repeat(44),
      publicKeyFingerprint: 'f'.repeat(64),
      lastSeenAt: null,
      unpairedAt,
      issuedVerified: true,
    },
  });
}

describe('UninstallHostCommandHandler', () => {
  let hosts: Pick<HostRepositoryPort, 'findOneByIdForMachine' | 'save'>;
  let handler: UninstallHostCommandHandler;

  beforeEach(() => {
    hosts = {
      findOneByIdForMachine: vi.fn().mockResolvedValue(Some(host())),
      save: vi.fn(async (entity) => entity),
    };
    handler = new UninstallHostCommandHandler(
      hostRepositoryFake(hosts),
      new FakeClock(Time.fromDate(NOW)),
    );
  });

  const command = () => new UninstallHostCommand({ hostId: testId('host-1') });

  it('unpairs the calling host', async () => {
    await handler.execute(command());

    const [saved] = vi.mocked(hosts.save).mock.calls[0];
    expect(saved.unpairedAt).toEqual(NOW);
  });

  it('succeeds for a host the console already unpaired', async () => {
    vi.mocked(hosts.findOneByIdForMachine).mockResolvedValue(Some(host(new Date())));

    await expect(handler.execute(command())).resolves.toBeUndefined();
    expect(hosts.save).not.toHaveBeenCalled();
  });

  it('succeeds for a host whose row is gone', async () => {
    vi.mocked(hosts.findOneByIdForMachine).mockResolvedValue(None);

    await expect(handler.execute(command())).resolves.toBeUndefined();
    expect(hosts.save).not.toHaveBeenCalled();
  });

  it('succeeds, writing nothing more, when the console unpaired it between the read and the write', async () => {
    vi.mocked(hosts.findOneByIdForMachine)
      .mockResolvedValueOnce(Some(host()))
      .mockResolvedValueOnce(Some(host(new Date())));
    vi.mocked(hosts.save).mockRejectedValueOnce(new VersionConflictException('stale'));

    await expect(handler.execute(command())).resolves.toBeUndefined();
    expect(hosts.save).toHaveBeenCalledTimes(1);
  });
});
