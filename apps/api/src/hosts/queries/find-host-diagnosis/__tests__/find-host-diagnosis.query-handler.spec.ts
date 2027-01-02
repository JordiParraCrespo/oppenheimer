import { emptyScope } from '@oppenheimer/backend-authz';
import type { HostId } from '@oppenheimer/shared';
import { describe, expect, it } from 'vitest';
import { testId } from '../../../../__tests__/ids.spec-support';
import { hostAccessFake, hostDiagnosisFake } from '../../../__tests__/hosts-ports.spec-support';
import type { HostDiagnosisOutcome } from '../../../application/diagnosis/host-diagnosis.port';
import { HostNotFoundError } from '../../../application/host-errors.factory';
import { FindHostDiagnosisQuery } from '../find-host-diagnosis.query';
import { FindHostDiagnosisQueryHandler } from '../find-host-diagnosis.query-handler';

/**
 * What is wrong with a host is asked of its runner only for a person who may use the host, and a
 * host that was not checked is answered with an error that says why, never with an empty list.
 * The question and its answer on the wire are `relay-host-diagnosis.adapter.spec.ts`.
 */

const HOST = testId<HostId>('d0c6e4f2-3041-4c5d-8e6f-70819203b4c5');
const SCOPE = emptyScope(testId('jordi'));

const asking = (outcome: HostDiagnosisOutcome) =>
  new FindHostDiagnosisQueryHandler(
    hostAccessFake({ assertUsable: async () => ({ probedTools: null }) }),
    hostDiagnosisFake({ diagnose: async () => outcome }),
  ).execute(new FindHostDiagnosisQuery(SCOPE, HOST));

describe('FindHostDiagnosisQueryHandler', () => {
  // The findings name folders and errors of the machine.
  it('asks nothing of a host that the person may not use', async () => {
    const diagnosis = hostDiagnosisFake();
    const hosts = hostAccessFake({
      assertUsable: async () => {
        throw new HostNotFoundError();
      },
    });
    const handler = new FindHostDiagnosisQueryHandler(hosts, diagnosis);
    await expect(handler.execute(new FindHostDiagnosisQuery(SCOPE, HOST))).rejects.toMatchObject({
      code: 'HOSTS_001',
    });
    expect(diagnosis.diagnose).not.toHaveBeenCalled();
  });

  // An empty list would say that nothing is wrong with the host.
  it('answers with an error where the host was not checked', async () => {
    const findings = [{ check: 'disk', status: 'ok' as const, says: '40 GiB free' }];
    await expect(asking({ kind: 'diagnosed', findings })).resolves.toEqual(findings);
    for (const [outcome, refusal] of [
      [{ kind: 'host_offline' }, { code: 'HOSTS_008' }],
      [{ kind: 'not_supported' }, { code: 'HOSTS_011' }],
      // The rest share one code, so the detail says which it was. A slow host is nobody's to fix
      // here; a check that failed may be the runner's bug, so it is reported.
      [
        { kind: 'timed_out' },
        { code: 'HOSTS_012', detail: `Host ${HOST} did not answer in time`, reported: false },
      ],
      [
        { kind: 'failed', code: 'RUNNER_500' },
        { code: 'HOSTS_012', detail: `Host ${HOST} could not be checked`, reported: true },
      ],
      [
        { kind: 'failed', code: 'RUNNER_500', detail: 'a bug' },
        { code: 'HOSTS_012', detail: 'a bug', extensions: { upstreamCode: 'RUNNER_500' } },
      ],
    ] as const)
      await expect(asking(outcome), outcome.kind).rejects.toMatchObject(refusal);
  });
});
