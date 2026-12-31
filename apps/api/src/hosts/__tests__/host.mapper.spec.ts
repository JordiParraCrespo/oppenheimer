import { describe, expect, it } from 'vitest';
import { testId } from '../../__tests__/ids.spec-support';
import { HostMapper } from '../database/host.mapper';
import { HostMetadataMapper } from '../database/host-metadata.mapper';
import { type HostCapabilities, HostEntity } from '../domain/host.entity';
import { HostResponseMapper } from '../dtos/host-response.mapper';

function host(unpairedAt: Date | null = null, capabilities: HostCapabilities | null = null) {
  return HostEntity.create({
    id: testId('host-1'),
    props: {
      ownerUserId: testId('jordi'),
      name: 'optimus',
      hostname: 'optimus',
      os: 'ubuntu 24.04',
      arch: 'amd64',
      runnerVersion: '0.14.2',
      capabilities,
      publicKey: 'a'.repeat(44),
      publicKeyFingerprint: 'f'.repeat(64),
      lastSeenAt: new Date(),
      unpairedAt,
      issuedVerified: true,
    },
  });
}

describe('HostResponseMapper.toResponse', () => {
  const mapper = new HostMapper();
  const responseMapper = new HostResponseMapper();

  it('carries the running count and the status read off it', () => {
    const dto = responseMapper.toResponse(host(), { online: true, runningSessions: 2 });

    expect(dto.runningSessionCount).toBe(2);
    expect(dto.status).toBe('running');
  });

  it('reads a host with no view as offline with nothing running', () => {
    const dto = responseMapper.toResponse(host());

    expect(dto).toMatchObject({ online: false, runningSessionCount: 0, status: 'offline' });
  });

  it('reads a removed host as unpaired', () => {
    const dto = responseMapper.toResponse(host(new Date()), { online: true, runningSessions: 0 });

    expect(dto.status).toBe('unpaired');
  });

  it('does not offer Claude Code cloud from a host whose runner probed for claude and did not find it', () => {
    const tools = (claude: { path?: string }) => ({
      tools: [
        { name: 'git', path: '/usr/bin/git', required: true },
        { name: 'claude', required: false, ...claude },
      ],
    });
    const view = { online: true, liveCapabilities: ['session.cloud'] as const };

    expect(responseMapper.toResponse(host(null, tools({})), view).startsCloudSessions).toBe(false);
    expect(
      responseMapper.toResponse(host(null, tools({ path: '/usr/local/bin/claude' })), view)
        .startsCloudSessions,
    ).toBe(true);
  });

  it('offers Codex cloud from a host whose live runner takes it and has codex', () => {
    const view = {
      online: true,
      liveCapabilities: ['session.cloud', 'session.cloud.codex.threads'] as const,
    };
    const withCodex = host(null, {
      tools: [
        { name: 'codex', path: '/usr/local/bin/codex', required: false },
        { name: 'claude', required: false },
      ],
    });

    const dto = responseMapper.toResponse(withCodex, view);
    expect(dto.startsCodexCloudSessions).toBe(true);
    expect(dto.startsCloudSessions).toBe(false);
  });

  it('names the claude.ai account the host’s claude is signed in as, and none without one', () => {
    expect(
      responseMapper.toResponse(host(null, { claudeAccount: 'ana@example.com' })).claudeAccount,
    ).toBe('ana@example.com');
    expect(responseMapper.toResponse(host(null, { tools: [] })).claudeAccount).toBeNull();
    expect(responseMapper.toResponse(host()).claudeAccount).toBeNull();
  });

  it('answers the whole host, its live disk reading over the report’s and pg’s bigints as numbers', () => {
    const at = (time: string) => new Date(`2026-10-05T${time}.000Z`);
    const inventory = HostMetadataMapper.inventoryToDomain({
      hostId: testId('host-1'),
      factsHash: 'h'.repeat(64),
      platform: 'ubuntu',
      osName: 'Ubuntu',
      osVersion: '24.04',
      kernelVersion: '6.8.0',
      arch: 'arm64',
      hostname: 'optimus.local',
      cpuModel: 'Ampere',
      cpuCount: 8,
      memoryTotalBytes: '16000000000',
      diskTotalBytes: null,
      virtualization: 'kvm',
      cloudProvider: 'hetzner',
      timezone: 'Europe/Madrid',
      bootedAt: at('08:00:00'),
      runnerVersion: '0.15.0',
      channel: 'stable',
      serviceManager: 'systemd',
      tools: [],
      facts: { diskFreeBytes: 10, claudeAccount: 'ana@example.com' },
      changedAt: at('09:00:00'),
      createdAt: at('07:00:00'),
      updatedAt: at('09:00:00'),
    });
    const vitals = HostMetadataMapper.vitalsToDomain({
      hostId: testId('host-1'),
      lastSeenAt: at('10:00:00'),
      connectedAt: at('09:30:00'),
      currentNetworkId: 'network-1',
      roundTripMillis: 24,
      loadAverage: '0.75',
      memoryAvailableBytes: '8000000000',
      diskFreeBytes: '5000000000',
      createdAt: at('07:00:00'),
      updatedAt: at('10:00:00'),
    });
    const network = HostMetadataMapper.networkToDomain({
      id: 'network-1',
      hostId: testId('host-1'),
      ip: '203.0.113.7',
      countryCode: 'ES',
      region: null,
      city: 'Madrid',
      asn: 64500,
      asnOrg: 'Example',
      firstSeenAt: at('07:00:00'),
      lastSeenAt: at('10:00:00'),
      createdAt: at('07:00:00'),
      updatedAt: at('10:00:00'),
    });
    const record = mapper.toPersistence(host());
    record.createdAt = at('06:00:00');
    record.updatedAt = at('06:30:00');
    const read = mapper.toDomain(record, { inventory, vitals, network, online: true });
    const dto = responseMapper.toResponse(read, { online: true, inventory, vitals, network });

    expect(JSON.parse(JSON.stringify(dto))).toMatchInlineSnapshot(`
      {
        "arch": "arm64",
        "capabilities": {
          "claudeAccount": "ana@example.com",
          "diskFreeBytes": 5000000000,
        },
        "claudeAccount": "ana@example.com",
        "createdAt": "2026-10-05T06:00:00.000Z",
        "hostname": "optimus.local",
        "id": "host-1",
        "lastSeenAt": "2026-10-05T10:00:00.000Z",
        "machine": {
          "bootedAt": "2026-10-05T08:00:00.000Z",
          "changedAt": "2026-10-05T09:00:00.000Z",
          "channel": "stable",
          "cloudProvider": "hetzner",
          "cpuCount": 8,
          "cpuModel": "Ampere",
          "diskTotalBytes": null,
          "kernelVersion": "6.8.0",
          "memoryTotalBytes": 16000000000,
          "osName": "Ubuntu",
          "serviceManager": "systemd",
          "timezone": "Europe/Madrid",
          "virtualization": "kvm",
        },
        "name": "optimus",
        "network": {
          "asn": 64500,
          "asnOrg": "Example",
          "city": "Madrid",
          "countryCode": "ES",
          "firstSeenAt": "2026-10-05T07:00:00.000Z",
          "ip": "203.0.113.7",
          "lastSeenAt": "2026-10-05T10:00:00.000Z",
          "region": null,
        },
        "online": true,
        "os": "ubuntu 24.04",
        "ownerUserId": "jordi",
        "publicKeyFingerprint": "ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff",
        "runnerVersion": "0.15.0",
        "runningSessionCount": 0,
        "startsAntigravityCloudSessions": null,
        "startsCloudSessions": null,
        "startsCodexCloudSessions": null,
        "status": "idle",
        "unpairedAt": null,
        "updatedAt": "2026-10-05T06:30:00.000Z",
        "vitals": {
          "connectedAt": "2026-10-05T09:30:00.000Z",
          "diskFreeBytes": 5000000000,
          "loadAverage": 0.75,
          "memoryAvailableBytes": 8000000000,
          "roundTripMillis": 24,
        },
      }
    `);
  });
});
