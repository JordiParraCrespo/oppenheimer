import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { Clock } from '@oppenheimer/backend-core';
import { ungrantableScopes } from '@oppenheimer/shared';
import type { CredentialIssuancePort } from '../../../auth/application/credential-issuance.port';
import { CREDENTIAL_ISSUANCE } from '../../../auth/auth.di-tokens';
import { AbilityFactory } from '../../../roles/application/ability.factory';
import { API_TOKEN_REPOSITORY, ORGANIZATION_MEMBERSHIP_READER } from '../../api-tokens.di-tokens';
import {
  ApiTokenLimitReachedError,
  ApiTokenNotAMemberError,
  ApiTokenScopesExceedGranterError,
} from '../../application/api-token-errors.factory';
import type { ApiTokenRepositoryPort } from '../../database/api-token.repository.port';
import type { OrganizationMembershipReaderPort } from '../../database/organization-membership.repository.port';
import { ApiTokenEntity } from '../../domain/api-token.entity';
import { mintingRefusal } from '../../domain/minting-reach.policy';
import { CreateApiTokenCommand } from './create-api-token.command';

const MAX_ACTIVE_TOKENS_PER_USER = 50;

/**
 * What the caller gets back. Commands normally return just the aggregate id,
 * but the secret exists only inside this handler — it is hashed before being
 * persisted, so no follow-up query could ever recover it.
 */
export interface CreateApiTokenResult {
  tokenId: string;
  secret: string;
}

/**
 * The guard that admitted this request has already confirmed the caller may
 * create tokens at all. This handler enforces the rule that makes scoped
 * credentials safe: **a token may never carry more reach than its creator**.
 * The creator's effective ability is rebuilt here from their roles rather than
 * trusted from the request, and every requested scope is checked against it.
 * Before any of that, where the deployment delivers email, the creator must
 * have proven their address (`CREDENTIAL_ISSUANCE`, `mayIssueCredential`).
 */
@CommandHandler(CreateApiTokenCommand)
export class CreateApiTokenCommandHandler
  implements ICommandHandler<CreateApiTokenCommand, CreateApiTokenResult>
{
  constructor(
    @Inject(API_TOKEN_REPOSITORY)
    private readonly apiTokenRepository: ApiTokenRepositoryPort,
    @Inject(ORGANIZATION_MEMBERSHIP_READER)
    private readonly memberships: OrganizationMembershipReaderPort,
    private readonly abilityFactory: AbilityFactory,
    @Inject(CREDENTIAL_ISSUANCE)
    private readonly issuance: CredentialIssuancePort,
    private readonly clock: Clock,
  ) {}

  async execute(command: CreateApiTokenCommand): Promise<CreateApiTokenResult> {
    const now = this.clock.now().toDate();
    await this.issuance.assertMayIssue(command.actor.id);

    const ability = await this.abilityFactory.createForUser(
      { id: command.actor.id, role: command.actor.role },
      { organizationId: command.actor.organizationId ?? null },
    );

    const refusal = mintingRefusal(
      ungrantableScopes(ability, command.scopes),
      command.actor.credential,
      command,
      now,
    );
    if (refusal) {
      throw new ApiTokenScopesExceedGranterError({
        detail: refusal.detail,
        extensions: { ungrantableScopes: refusal.ungrantableScopes },
      });
    }

    await this.assertMemberOfRequestedOrganizations(command);

    const { token, secret } = ApiTokenEntity.issue({
      userId: command.actor.id,
      name: command.name,
      scopes: command.scopes,
      organizationIds: command.organizationIds,
      ipAllowlist: command.ipAllowlist,
      expiresInDays: command.expiresInDays,
      issuedUnder: command.actor.issuedUnder,
      now,
    });

    const outcome = await this.apiTokenRepository.insertWithinLimit(
      token,
      MAX_ACTIVE_TOKENS_PER_USER,
      now,
    );
    if (outcome === 'limit_reached') throw new ApiTokenLimitReachedError();

    return { tokenId: token.id, secret };
  }

  /**
   * Restricting a token to organizations the creator has no part in would
   * either be a no-op or an attempt to probe for organization ids, so it is
   * refused outright.
   */
  private async assertMemberOfRequestedOrganizations(
    command: CreateApiTokenCommand,
  ): Promise<void> {
    if (!command.organizationIds || command.organizationIds.length === 0) return;

    const memberOf = new Set(await this.memberships.findOrganizationIdsForUser(command.actor.id));
    const foreign = command.organizationIds.filter((id) => !memberOf.has(id));
    if (foreign.length > 0) throw new ApiTokenNotAMemberError();
  }
}
