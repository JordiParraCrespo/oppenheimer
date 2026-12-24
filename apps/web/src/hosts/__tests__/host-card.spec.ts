import { HostEntity } from '@oppenheimer/frontend-consumer';
import { describe, expect, it } from 'vitest';
import { cardStatusOf, metaPartsOf } from '../screens/hosts-settings/lib/host-card';

function host(
  details: Partial<HostEntity['details']> = {},
  runnerVersion: string | null = '0.14.2',
) {
  return new HostEntity(
    'h-1',
    'optimus',
    true,
    'optimus',
    'ubuntu 24.04',
    'amd64',
    runnerVersion,
    new Date(),
    new Date(),
    {
      status: 'idle',
      runningSessionCount: 0,
      osName: null,
      cpuCount: null,
      memoryTotalBytes: null,
      cloudProvider: null,
      countryCode: null,
      city: null,
      asnOrg: null,
      roundTripMillis: null,
      startsCloud: { 'claude-code': false, codex: false, antigravity: false },
      claudeAccount: null,
      ...details,
    },
  );
}

describe('cardStatusOf', () => {
  it('passes running and idle through and draws everything else as offline', () => {
    expect(cardStatusOf(host({ status: 'running' }))).toBe('running');
    expect(cardStatusOf(host({ status: 'idle' }))).toBe('idle');
    expect(cardStatusOf(host({ status: 'offline' }))).toBe('offline');
    expect(cardStatusOf(host({ status: 'unpaired' }))).toBe('offline');
  });
});

describe('metaPartsOf', () => {
  it('reads the frame’s order: OS, vCPUs, where it connects from; the runner is the card’s own slot', () => {
    expect(
      metaPartsOf(
        host({
          osName: 'Ubuntu 24.04.1 LTS',
          cpuCount: 32,
          memoryTotalBytes: 64 * 1024 ** 3,
          city: 'Madrid',
          countryCode: 'ES',
        }),
      ),
    ).toEqual([
      { kind: 'text', value: 'Ubuntu 24.04.1 LTS' },
      { kind: 'cpus', count: 32 },
      { kind: 'text', value: 'Madrid, ES' },
    ]);
  });

  it('ends on the claude.ai account the host’s claude is signed in as', () => {
    expect(metaPartsOf(host({ claudeAccount: 'ana@example.com' })).at(-1)).toEqual({
      kind: 'claude',
      account: 'ana@example.com',
    });
  });

  it('places a host by country alone when the city is unknown', () => {
    expect(metaPartsOf(host({ countryCode: 'ES' }, null))).toEqual([
      { kind: 'text', value: 'ubuntu 24.04' },
      { kind: 'text', value: 'ES' },
    ]);
  });

  it('shows only what is known, falling back to the platform for the OS', () => {
    expect(metaPartsOf(host({}, null))).toEqual([{ kind: 'text', value: 'ubuntu 24.04' }]);
  });
});
