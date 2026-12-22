import { Inject, Injectable } from '@nestjs/common';
import { AppError } from '@oppenheimer/backend-core';
import { PRINCIPAL_REPOSITORY } from '../authz.di-tokens';
import type { PrincipalRepositoryPort } from '../database/principal.repository.port';
import type { AccessGrantPrincipalType } from '../domain/access-grant.entity';
import { AccessGrantErrors } from '../domain/access-grant.errors';

/**
 * Confirms the principal named by a grant belongs to the organization.
 *
 * Without this a grant could name a user, team or role from another tenant and
 * quietly bridge the two.
 */
@Injectable()
export class PrincipalResidencyChecker {
  constructor(
    @Inject(PRINCIPAL_REPOSITORY)
    private readonly principals: PrincipalRepositoryPort,
  ) {}

  async assertBelongs(
    organizationId: string,
    principalType: AccessGrantPrincipalType,
    principalId: string,
  ): Promise<void> {
    if (await this.principals.existsInOrganization(organizationId, principalType, principalId)) {
      return;
    }

    throw new AppError(AccessGrantErrors.PRINCIPAL_OUTSIDE_ORGANIZATION, {
      detail: `${principalType} ${principalId} is not part of this organization`,
    });
  }
}
