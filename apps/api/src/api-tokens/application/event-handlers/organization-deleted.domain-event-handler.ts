import { Inject, Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { Clock } from '@oppenheimer/backend-core';
import { OrganizationDeletedDomainEvent } from '../../../organizations/domain/events/organization-deleted.domain-event';
import { API_TOKEN_REPOSITORY } from '../../api-tokens.di-tokens';
import type { ApiTokenRepositoryPort } from '../../database/api-token.repository.port';

/**
 * Revokes the tokens anyone pinned to an organization that was deleted, as
 * `MembershipEndedDomainEventHandler` does for one person who leaves. The pin is
 * a list in the token's row and no foreign key, so nothing else ends them: they
 * would stay listed as active, and count against their owner's limit, while
 * `ApiTokenCredentialResolver` refuses every call made with them.
 */
@Injectable()
export class OrganizationDeletedDomainEventHandler {
  private readonly logger = new Logger(OrganizationDeletedDomainEventHandler.name);

  constructor(
    @Inject(API_TOKEN_REPOSITORY)
    private readonly apiTokens: ApiTokenRepositoryPort,
    private readonly clock: Clock,
  ) {}

  @OnEvent(OrganizationDeletedDomainEvent.name, { suppressErrors: false })
  async handle(event: Pick<OrganizationDeletedDomainEvent, 'aggregateId'>): Promise<void> {
    const revoked = await this.apiTokens.revokeAllPinnedTo(
      event.aggregateId,
      this.clock.now().toDate(),
    );
    if (revoked.length === 0) return;
    this.logger.log({
      message: 'Revoked the API tokens pinned to a deleted organization',
      organizationId: event.aggregateId,
      tokenIds: revoked,
    });
  }
}
