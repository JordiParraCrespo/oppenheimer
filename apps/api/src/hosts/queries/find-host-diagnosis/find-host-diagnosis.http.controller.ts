import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  UseGuards,
  UseInterceptors,
  Version,
} from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { ApiAuthProblemResponses, ApiProblemResponse } from '@oppenheimer/backend-core';
import type { HostId } from '@oppenheimer/shared';
import { CheckPolicies } from '../../../auth/decorators/check-policies.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../auth/guards/policies.guard';
import { CurrentAccessScope } from '../../../authz/decorators/current-access-scope.decorator';
import { AccessScopeInterceptor } from '../../../authz/interceptors/access-scope.interceptor';
import type { HostFinding } from '../../application/diagnosis/host-diagnosis.port';
import { HostDiagnosisResponseDto } from '../../dtos/host-diagnosis.response.dto';
import { FindHostDiagnosisQuery } from './find-host-diagnosis.query';

@ApiTags('Hosts')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('hosts')
export class FindHostDiagnosisHttpController {
  constructor(private readonly queryBus: QueryBus) {}

  @Get(':id/diagnosis')
  @Version('1')
  @CheckPolicies({ action: 'read', subject: 'Host' })
  @RequireScopes('hosts:read')
  @ApiOperation({
    summary: 'Check a host',
    description:
      'What `oppenheimer-runner doctor` finds on the host now: each check, whether it is well, and for a problem its `DOCTOR_…` code, since when, and what to do. Asked of the runner live, which can take ten seconds; nothing is cached and nothing on the host changes.',
  })
  @ApiResponse({ status: 200, type: HostDiagnosisResponseDto })
  @ApiProblemResponse({ status: 404, description: 'Host not found', code: 'HOSTS_001' })
  @ApiProblemResponse({ status: 409, description: 'The host is not connected', code: 'HOSTS_008' })
  @ApiProblemResponse({ status: 409, description: 'Runner too old', code: 'HOSTS_011' })
  @ApiProblemResponse({ status: 504, description: 'No answer', code: 'HOSTS_012' })
  async find(
    @CurrentAccessScope() scope: AccessScope,
    @Param('id', ParseUUIDPipe) id: HostId,
  ): Promise<HostDiagnosisResponseDto> {
    const findings = await this.queryBus.execute<FindHostDiagnosisQuery, HostFinding[]>(
      new FindHostDiagnosisQuery(scope, id),
    );
    return {
      findings: findings.map(({ check, status, code, says, fix, since }) => ({
        check,
        status,
        code: code ?? null,
        says,
        fix: fix ?? null,
        since: since ?? null,
      })),
    };
  }
}
