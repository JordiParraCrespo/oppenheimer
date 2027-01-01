import type { AccessScope } from '@oppenheimer/backend-authz';
import { None, Some } from 'oxide.ts';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { testId } from '../../../__tests__/ids.spec-support';
import { hostRepositoryFake } from '../../__tests__/hosts-ports.spec-support';
import type { HostRepositoryPort } from '../../database/host.repository.port';
import { HostEntity } from '../../domain/host.entity';
import { HostAccessResolver } from '../access/host-access.resolver';

const FINGERPRINT = 'f'.repeat(64);

function scope(overrides: Partial<AccessScope> = {}): AccessScope {
  return {
    userId: testId('jordi'),
    organizationId: testId('org-1'),
    teamIds: [],
    grants: new Map(),
    bypass: false,
    ...overrides,
  };
}

function host(
  unpairedAt: Date | null = null,
  capabilities: Record<string, unknown> | null = null,
): HostEntity {
  return HostEntity.create({
    id: testId('host-1'),
    props: {
      ownerUserId: testId('jordi'),
      name: 'Dev box',
      hostname: null,
      os: null,
      arch: null,
      runnerVersion: null,
      capabilities,
      publicKey: 'a'.repeat(44),
      publicKeyFingerprint: FINGERPRINT,
      lastSeenAt: null,
      unpairedAt,
      issuedVerified: true,
    },
  });
}

describe('HostAccessResolver', () => {
  let hosts: Pick<HostRepositoryPort, 'findOneById'>;
  let resolver: HostAccessResolver;

  beforeEach(() => {
    hosts = { findOneById: vi.fn().mockResolvedValue(Some(host())) };
    resolver = new HostAccessResolver(hostRepositoryFake(hosts));
  });

  it('reports the tool names the runner probed, which say what it can start', async () => {
    vi.mocked(hosts.findOneById).mockResolvedValue(
      Some(
        host(null, {
          tools: [
            { name: 'git', path: '/usr/bin/git', required: true },
            { name: 'grok', required: false },
          ],
        }),
      ),
    );

    await expect(resolver.assertUsable(scope(), testId('host-1'))).resolves.toEqual({
      probedTools: ['git', 'grok'],
    });
  });

  it('admits a host the caller can reach', async () => {
    await expect(resolver.assertUsable(scope(), testId('host-1'))).resolves.toEqual({
      probedTools: null,
    });
    expect(hosts.findOneById).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'jordi' }),
      'host-1',
    );
  });

  it('refuses a host outside the caller’s scope as missing', async () => {
    vi.mocked(hosts.findOneById).mockResolvedValue(None);

    await expect(resolver.assertUsable(scope(), testId('host-1'))).rejects.toMatchObject({
      code: 'HOSTS_001',
    });
  });

  it('refuses an unpaired host, and says no more than "missing"', async () => {
    vi.mocked(hosts.findOneById).mockResolvedValue(Some(host(new Date())));

    await expect(resolver.assertUsable(scope(), testId('host-1'))).rejects.toMatchObject({
      code: 'HOSTS_001',
    });
  });

  // What breaks this: a session on a removed host that waits for ever for its answer,
  // or one on a host that is only out of reach closed without asking it.
  it.each([
    ['a removed host', Some(host(new Date())), true],
    ['a paired host', Some(host()), false],
    ['a host out of reach', None, false],
  ])('says whether the host was removed: %s', async (_, found, removed) => {
    vi.mocked(hosts.findOneById).mockResolvedValue(found);

    await expect(resolver.isRemoved(scope(), testId('host-1'))).resolves.toBe(removed);
    expect(hosts.findOneById).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'jordi' }),
      'host-1',
    );
  });
});
