import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import type { HostAccessPort } from '../../application/access/host-access.port';
import type {
  HostDiagnosisPort,
  HostFinding,
} from '../../application/diagnosis/host-diagnosis.port';
import {
  HostDiagnosisUnansweredError,
  HostDiagnosisUnsupportedError,
  HostOfflineError,
} from '../../application/host-errors.factory';
import { HOST_ACCESS, HOST_DIAGNOSIS } from '../../hosts.di-tokens';
import { FindHostDiagnosisQuery } from './find-host-diagnosis.query';

/**
 * What the runner finds wrong with its host, asked of it now. The host is
 * checked first with the check a session's create makes, so only its owner
 * reads the folders and the errors the findings name.
 */
@QueryHandler(FindHostDiagnosisQuery)
export class FindHostDiagnosisQueryHandler
  implements IQueryHandler<FindHostDiagnosisQuery, HostFinding[]>
{
  constructor(
    @Inject(HOST_ACCESS) private readonly hosts: HostAccessPort,
    @Inject(HOST_DIAGNOSIS) private readonly diagnosis: HostDiagnosisPort,
  ) {}

  async execute({ scope, hostId }: FindHostDiagnosisQuery): Promise<HostFinding[]> {
    await this.hosts.assertUsable(scope, hostId);
    const outcome = await this.diagnosis.diagnose(hostId);
    switch (outcome.kind) {
      case 'diagnosed':
        return outcome.findings;
      case 'host_offline':
        throw new HostOfflineError({ detail: `Host ${hostId} holds no link right now` });
      case 'not_supported':
        throw new HostDiagnosisUnsupportedError({
          detail: `Update the runner on host ${hostId} to check the host from here`,
        });
      case 'timed_out':
        throw new HostDiagnosisUnansweredError({
          detail: `Host ${hostId} did not answer in time`,
          reported: false,
        });
      case 'failed':
        throw new HostDiagnosisUnansweredError({
          detail: outcome.detail ?? `Host ${hostId} could not be checked`,
          extensions: { upstreamCode: outcome.code },
        });
    }
  }
}
