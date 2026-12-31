import { Inject, Injectable } from '@nestjs/common';
import type { OrganizationId } from '@oppenheimer/shared';
import { PRINCIPAL_REPOSITORY } from '../authz.di-tokens';
import type { PrincipalRepositoryPort } from '../database/principal.repository.port';
import type { AccessGrantPrincipalType } from '../domain/access-grant.entity';
import { AccessGrantPrincipalOutsideOrganizationError } from './access-grant-errors.factory';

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
    organizationId: OrganizationId,
    principalType: AccessGrantPrincipalType,
    principalId: string,
  ): Promise<void> {
    if (await this.principals.existsInOrganization(organizationId, principalType, principalId)) {
      return;
    }

    throw new AccessGrantPrincipalOutsideOrganizationError({
      detail: `${principalType} ${principalId} is not part of this organization`,
    });
  }
}
