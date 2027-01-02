import { Injectable } from '@nestjs/common';
import type { OrganizationId, UserId } from '@oppenheimer/shared';
import { type EntityManager, IsNull } from 'typeorm';
import { Session } from './session.orm-entity';
import type { SessionSelectionRepositoryPort } from './session-selection.repository.port';

@Injectable()
export class SessionSelectionRepository implements SessionSelectionRepositoryPort {
  async selectWhereNone(
    userId: UserId,
    organizationId: OrganizationId,
    manager: EntityManager,
  ): Promise<void> {
    // allow(account-skips-session-cache): the caller's transaction is still open; it refreshes the cache after the commit, as the port says
    await manager.update(
      Session,
      { userId, activeOrganizationId: IsNull() },
      { activeOrganizationId: organizationId },
    );
  }

  async moveFrom(
    userId: UserId,
    from: OrganizationId,
    to: OrganizationId | null,
    manager: EntityManager,
  ): Promise<void> {
    // allow(account-skips-session-cache): the caller's transaction is still open; it refreshes the cache after the commit, as the port says
    await manager.update(
      Session,
      { userId, activeOrganizationId: from },
      { activeOrganizationId: to, activeTeamId: null },
    );
  }
}
