import { Inject, Injectable } from '@nestjs/common';
import { OutboxService } from '@oppenheimer/backend-ddd';
import type { OrganizationId, UserId } from '@oppenheimer/shared';
import { Not } from 'typeorm';
import { SESSION_SELECTION } from '../../auth/auth.di-tokens';
import type { SessionSelectionRepositoryPort } from '../../auth/database/session-selection.repository.port';
import { ACCESS_GRANT_REPOSITORY } from '../../authz/authz.di-tokens';
import type { AccessGrantRepositoryPort } from '../../authz/database/access-grant.repository.port';
import type { UserRoleRepositoryPort } from '../../roles/database/user-role.repository.port';
import { USER_ROLE_REPOSITORY } from '../../roles/roles.di-tokens';
import { MembershipEndedDomainEvent } from '../domain/events/membership-ended.domain-event';
import { MemberOrmEntity } from './member.orm-entity';
import type { OrganizationAccessRepositoryPort } from './organization-access.repository.port';

/**
 * One transaction for the three writes and the event, so a failure part way
 * leaves the person exactly as they were rather than with no roles but a
 * session still acting in the organization. Each is written by the module that
 * owns its table, through a port that takes this transaction's manager.
 * `MembershipEndedDomainEvent` is staged on the outbox in it, so the modules
 * that owe the end of a membership something (the person's API tokens pinned
 * here) hear of it exactly when it commits.
 */
@Injectable()
export class OrganizationAccessRepository implements OrganizationAccessRepositoryPort {
  constructor(
    @Inject(USER_ROLE_REPOSITORY)
    private readonly userRoles: UserRoleRepositoryPort,
    @Inject(ACCESS_GRANT_REPOSITORY)
    private readonly grants: AccessGrantRepositoryPort,
    @Inject(SESSION_SELECTION)
    private readonly sessions: SessionSelectionRepositoryPort,
    private readonly outbox: OutboxService,
  ) {}

  async revokeFor(userId: UserId, organizationId: OrganizationId): Promise<void> {
    await this.outbox.transaction(async (manager) => {
      await this.userRoles.setRolesForUser(userId, [], organizationId, manager);
      await this.grants.deleteForUser(organizationId, userId, manager);

      // An organization the person is still in, and so may still act in: never
      // the one they are leaving, whether or not its row is gone yet.
      const fallback = await manager.findOne(MemberOrmEntity, {
        where: { userId, organizationId: Not(organizationId) },
        order: { createdAt: 'ASC' },
      });
      await this.sessions.moveFrom(
        userId,
        organizationId,
        fallback?.organizationId ?? null,
        manager,
      );

      await this.outbox.stageEvents(manager, [
        new MembershipEndedDomainEvent({
          aggregateId: organizationId,
          userId,
          reason:
            'A membership ended; the API tokens its person pinned to the organization must be revoked',
        }),
      ]);
    });
  }
}
