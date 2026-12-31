import { Inject, Injectable, Logger } from '@nestjs/common';
import { AppError, Clock, loggedError, requireFound } from '@oppenheimer/backend-core';
import type { CredentialOwnerPort } from '../../auth/application/credential-owner.port';
import type { CredentialResolverPort } from '../../auth/application/credential-resolver.port';
import { CREDENTIAL_OWNER } from '../../auth/auth.di-tokens';
import { AuthErrors } from '../../auth/domain/auth.errors';
import type { ScopeContext, ScopedRequest } from '../../auth/domain/scope-context.types';
import { API_TOKEN_REPOSITORY, ORGANIZATION_MEMBERSHIP_READER } from '../api-tokens.di-tokens';
import type { ApiTokenRepositoryPort } from '../database/api-token.repository.port';
import type { OrganizationMembershipReaderPort } from '../database/organization-membership.repository.port';
import type { ApiTokenEntity } from '../domain/api-token.entity';
import { API_TOKEN_CREDENTIAL_KIND, isLastUseStale } from '../domain/api-token.entity';
import { hashApiTokenSecret, isApiTokenSecret } from '../domain/api-token-secret.factory';
import { ApiTokenIpNotAllowedError } from './api-token-errors.factory';
import { apiTokenUsageNotRecordedLog } from './api-token-log.factory';

/**
 * `oppenheimer_pat_…` secrets, presented as a bearer credential or in
 * `x-api-key`; this resolver claims the prefix they are minted with.
 *
 * Everything a token can fail on (unknown digest, revoked, expired, an address
 * outside its allowlist, an organization pin its owner has left) is decided
 * here, against this module's repository, because this module is what those
 * rules belong to.
 */
@Injectable()
export class ApiTokenCredentialResolver implements CredentialResolverPort {
  readonly kind = API_TOKEN_CREDENTIAL_KIND;

  private readonly logger = new Logger(ApiTokenCredentialResolver.name);

  constructor(
    @Inject(API_TOKEN_REPOSITORY)
    private readonly apiTokens: ApiTokenRepositoryPort,
    @Inject(CREDENTIAL_OWNER)
    private readonly owners: CredentialOwnerPort,
    @Inject(ORGANIZATION_MEMBERSHIP_READER)
    private readonly memberships: OrganizationMembershipReaderPort,
    private readonly clock: Clock,
  ) {}

  /** Our secrets carry a namespace prefix, so the shape check is exact. */
  recognises(presented: string): boolean {
    return isApiTokenSecret(presented);
  }

  async resolve(secret: string, request: ScopedRequest): Promise<ScopeContext> {
    const found = await this.apiTokens.findOneByHash(hashApiTokenSecret(secret));
    const token = requireFound(found, AuthErrors.INVALID_CREDENTIAL);
    const now = this.clock.now().toDate();
    const rejection = token.rejectionReason({ now, ipAddress: sourceAddress(request) });

    if (rejection === 'ip-not-allowed') throw new ApiTokenIpNotAllowedError();
    // Revoked and expired share the credential error: distinguishing them
    // would tell an attacker which of their guesses used to be real.
    if (rejection) throw new AppError(AuthErrors.INVALID_CREDENTIAL);
    if (!(await this.ownerStillHoldsPin(token))) throw new AppError(AuthErrors.INVALID_CREDENTIAL);

    // Best-effort usage stamp — never let it fail the request. The token is
    // already loaded, so skipping a fresh stamp costs nothing to decide.
    if (isLastUseStale(token.lastUsedAt, now)) {
      void this.apiTokens
        .touchLastUsedAt(token.id, now)
        .catch((error) =>
          this.logger.warn(
            apiTokenUsageNotRecordedLog({ tokenId: token.id, error: loggedError(error) }),
          ),
        );
    }

    return {
      kind: this.kind,
      credentialId: token.id,
      userId: token.userId,
      owner: await this.owners.requireActiveOwner(token.userId),
      scopes: token.scopes,
      resourceScope: token.resourceScope,
      expiresAt: token.expiresAt,
      issuedAt: token.issuedAt,
      ipAllowlist: token.ipAllowlist,
      prefix: token.prefix,
      // A token minted with this one may not outlive it or work from outside its addresses.
      mintingBounds: { expiresAt: token.expiresAt, ipAllowlist: token.ipAllowlist },
    };
  }

  /**
   * Whether the owner is still a member of every organization the token is
   * pinned to. Removing a member, or deleting the organization, revokes the
   * tokens pinned to it through the outbox (`MembershipEndedDomainEventHandler`,
   * `OrganizationDeletedDomainEventHandler`); this is the backstop for the
   * moment before that is delivered, and for an organization deleted before
   * deleting one revoked them.
   * A token that follows its owner's memberships costs nothing here; a pinned
   * one costs one read of `member` by its indexed `userId`.
   */
  private async ownerStillHoldsPin(token: ApiTokenEntity): Promise<boolean> {
    const pinned = token.organizationIds;
    if (!pinned) return true;
    const held = new Set(await this.memberships.findOrganizationIdsForUser(token.userId));
    return pinned.every((organizationId) => held.has(organizationId));
  }
}

/**
 * The request's source address. Behind a proxy this is the proxy's address
 * unless `TRUST_PROXY` (`app.config.ts`) names the hops, so an IP allowlist
 * should only be relied on once that is set.
 */
function sourceAddress(request: ScopedRequest): string | null {
  return request.ip ?? request.socket?.remoteAddress ?? null;
}
