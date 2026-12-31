import type { OrganizationId, UserId } from '@oppenheimer/shared';
import type { EntityManager } from 'typeorm';

/**
 * Which organization a person's sessions have open, for the modules that give
 * and take one. Each write joins the caller's transaction, so a selection never
 * disagrees with the membership it follows, and goes past Better Auth: the
 * caller refreshes `SESSION_CACHE` once its transaction has committed.
 */
export interface SessionSelectionRepositoryPort {
  /** Opens `organizationId` in the sessions of `userId` that have none open. */
  selectWhereNone(
    userId: UserId,
    organizationId: OrganizationId,
    manager: EntityManager,
  ): Promise<void>;
  /**
   * Moves the sessions of `userId` that have `from` open to `to` (`null`: to
   * none), and clears their selected workspace, which was one of `from`.
   */
  moveFrom(
    userId: UserId,
    from: OrganizationId,
    to: OrganizationId | null,
    manager: EntityManager,
  ): Promise<void>;
}
