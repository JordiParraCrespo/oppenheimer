import type { AccessScope } from '@oppenheimer/backend-authz';
import { describe, expect, it } from 'vitest';
import { hostAccessFake, hostDiagnosisFake } from '../../../__tests__/hosts-ports.spec-support';
import type { HostDiagnosisOutcome } from '../../../application/diagnosis/host-diagnosis.port';
import { HostNotFoundError } from '../../../application/host-errors.factory';
import { FindHostDiagnosisQuery } from '../find-host-diagnosis.query';
import { FindHostDiagnosisQueryHandler } from '../find-host-diagnosis.query-handler';

const HOST = 'd0c6e4f2-3041-4c5d-8e6f-70819203b4c5';
const SCOPE: AccessScope = {
  userId: 'jordi',
  organizationId: null,
  teamIds: [],
  grants: new Map(),
  bypass: false,
};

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
    for (const [outcome, code] of [
      [{ kind: 'host_offline' }, 'HOSTS_008'],
      [{ kind: 'not_supported' }, 'HOSTS_011'],
      [{ kind: 'timed_out' }, 'HOSTS_012'],
      [{ kind: 'failed', code: 'RUNNER_500' }, 'HOSTS_012'],
    ] as const)
      await expect(asking(outcome), outcome.kind).rejects.toMatchObject({ code });
  });
});
