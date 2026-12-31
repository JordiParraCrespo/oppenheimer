import type { HostId } from '@oppenheimer/shared';
import { testId } from '../../../__tests__/ids.spec-support';
import 'reflect-metadata';
import { hostDiagnoseSchema, type RunnerCapability } from '@oppenheimer/shared/protocol';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { linkRegistryFake } from '../../../links/__tests__/links-ports.spec-support';
import { runnerLinkFake } from '../../../links/__tests__/runner-link.spec-support';
import { InProcessLinkReplies } from '../../../links/infrastructure/in-process-link-replies.adapter';
import {
  HOST_DIAGNOSIS_REPLY_MS,
  RelayHostDiagnosisAdapter,
} from '../relay-host-diagnosis.adapter';

const HOST = testId<HostId>('d0c6e4f2-3041-4c5d-8e6f-70819203b4c5');

function harness(capabilities: RunnerCapability[]) {
  const link = runnerLinkFake({
    hostId: HOST,
    capabilities,
    send: vi.fn().mockReturnValue(true),
  });
  const links = linkRegistryFake({ find: () => link });
  const replies = new InProcessLinkReplies();
  return { link, replies, adapter: new RelayHostDiagnosisAdapter(links, replies) };
}

afterEach(() => vi.useRealTimers());

describe('RelayHostDiagnosisAdapter', () => {
  // A runner that does not know the message logs it and never answers: every
  // host card would wait fifteen seconds and then blame the host.
  it('asks only a runner that names host.diagnose', async () => {
    const old = harness(['host.settings']);
    await expect(old.adapter.diagnose(HOST)).resolves.toEqual({ kind: 'not_supported' });
    expect(old.link.send).not.toHaveBeenCalled();
  });

  it('answers with the findings of the diagnosis that names its command', async () => {
    const { link, replies, adapter } = harness(['host.diagnose']);
    const pending = adapter.diagnose(HOST);
    const sent = hostDiagnoseSchema.strict().parse(vi.mocked(link.send).mock.calls[0]?.[0]);
    const findings = [{ check: 'disk', status: 'ok' as const, says: '40 GiB free' }];
    replies.settle(HOST, { type: 'host.diagnosis', commandId: sent.commandId, findings });
    await expect(pending).resolves.toEqual({ kind: 'diagnosed', findings });
  });

  // A failure or a silence read as "nothing found" would show a sick host as well.
  it('never answers a failure or a silence with findings', async () => {
    vi.useFakeTimers();
    const { link, replies, adapter } = harness(['host.diagnose']);
    const failing = adapter.diagnose(HOST);
    const sent = hostDiagnoseSchema.parse(vi.mocked(link.send).mock.calls[0]?.[0]);
    replies.settle(HOST, {
      type: 'command.failed',
      commandId: sent.commandId,
      code: 'RUNNER_500',
      detail: 'a bug',
    });
    await expect(failing).resolves.toEqual({ kind: 'failed', code: 'RUNNER_500', detail: 'a bug' });

    const silent = adapter.diagnose(HOST);
    await vi.advanceTimersByTimeAsync(HOST_DIAGNOSIS_REPLY_MS);
    await expect(silent).resolves.toEqual({ kind: 'timed_out' });
  });
});
