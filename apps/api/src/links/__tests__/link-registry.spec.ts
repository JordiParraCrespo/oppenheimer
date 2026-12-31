import { Duration, FakeClock, Time } from '@oppenheimer/backend-core';
import type { HostId } from '@oppenheimer/shared';
import { describe, expect, it, vi } from 'vitest';
import { testId } from '../../__tests__/ids.spec-support';
import type { RunnerLink } from '../application/link-registry.port';
import { InProcessLinkRegistry } from '../infrastructure/link-registry.adapter';

const clock = new FakeClock(Time.fromEpochMilliseconds(0));

function link(hostId: HostId, epoch: number): RunnerLink {
  return {
    hostId,
    runId: `run-${epoch}`,
    epoch,
    capabilities: [],
    send: vi.fn().mockReturnValue(true),
    sendBinary: vi.fn().mockReturnValue(true),
    openAttachment: vi.fn(),
    closeAttachment: vi.fn(),
    attachment: vi.fn(),
    attachmentCount: 0,
    takeSessionCommand: vi.fn(),
    close: vi.fn(),
  };
}

describe('InProcessLinkRegistry', () => {
  it('answers the link a host holds, and nothing for a host with none', () => {
    const registry = new InProcessLinkRegistry(clock);
    const first = link(testId('host-1'), 1);
    expect(registry.register(first)).toBeUndefined();
    expect(registry.find(testId('host-1'))).toBe(first);
    expect(registry.find(testId('host-2'))).toBeUndefined();
  });

  it('replaces an older link for the same host and reports it', () => {
    const registry = new InProcessLinkRegistry(clock);
    const older = link(testId('host-1'), 1);
    const newer = link(testId('host-1'), 2);
    registry.register(older);
    expect(registry.register(newer)).toBe(older);
    expect(registry.find(testId('host-1'))).toBe(newer);
  });

  it('ignores an unregister from a link that was already replaced', () => {
    const registry = new InProcessLinkRegistry(clock);
    const older = link(testId('host-1'), 1);
    const newer = link(testId('host-1'), 2);
    registry.register(older);
    registry.register(newer);
    // The old socket's close event arrives after the new link is up.
    registry.unregister(older);
    expect(registry.find(testId('host-1'))).toBe(newer);
    registry.unregister(newer);
    expect(registry.find(testId('host-1'))).toBeUndefined();
  });

  it('counts epochs per host', () => {
    const registry = new InProcessLinkRegistry(clock);
    expect(registry.nextEpoch(testId('a'))).toBe(1);
    expect(registry.nextEpoch(testId('a'))).toBe(2);
    expect(registry.nextEpoch(testId('b'))).toBe(1);
  });

  it('keeps epochs rising across a restart of the process', () => {
    const uptime = new FakeClock(Time.fromEpochMilliseconds(1_000));
    const before = new InProcessLinkRegistry(uptime);
    const first = before.nextEpoch(testId('a'));
    const second = before.nextEpoch(testId('a'));
    expect(second).toBeGreaterThan(first);
    uptime.advance(Duration.milliseconds(5));
    // A fresh registry is what a restarted API holds: no memory of the host.
    const after = new InProcessLinkRegistry(uptime);
    expect(after.nextEpoch(testId('a'))).toBeGreaterThan(second);
  });
});
