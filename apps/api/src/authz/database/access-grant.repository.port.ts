import type { Paginated } from '@oppenheimer/backend-ddd';
import type { Option } from 'oxide.ts';
import type { EntityManager } from 'typeorm';
import type { AccessGrantEntity } from '../domain/access-grant.entity';

/**
 * Lookups are organization-bound rather than by bare id: a grant in another
 * tenant must read as missing, not forbidden, so ids cannot be probed.
 */
export interface AccessGrantRepositoryPort {
  insert(entity: AccessGrantEntity): Promise<void>;
  findOneInOrganization(organizationId: string, id: string): Promise<Option<AccessGrantEntity>>;
  /** One page of the organization's grants, newest first. */
  findPageInOrganization(
    organizationId: string,
    page: { page: number; limit: number },
  ): Promise<Paginated<AccessGrantEntity>>;
  delete(entity: AccessGrantEntity): Promise<boolean>;
  /**
   * Delete every grant that names `userId` in the organization, on the
   * transaction that ends their membership of it.
   */
  deleteForUser(organizationId: string, userId: string, manager: EntityManager): Promise<void>;
  /**
   * Unexpired grants reaching any of these principals — the scope resolver's
   * hot path. Expiry is evaluated by the database so a skewed node cannot
   * extend a grant.
   */
  findActiveForPrincipals(
    organizationId: string,
    principals: readonly { principalType: string; principalId: string }[],
  ): Promise<AccessGrantEntity[]>;
}
