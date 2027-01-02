import type { Paginated, RepositoryPort } from '@oppenheimer/backend-ddd';
import type { OrganizationId } from '@oppenheimer/shared';
import type { Option } from 'oxide.ts';
import type { RoleEntity } from '../domain/role.entity';

export interface FindRolesParams {
  page: number;
  limit: number;
  search?: string;
  organizationId?: OrganizationId | null;
}

/** A role and where it lives: `organizationId` is null for a global one, and never changes. */
export interface RoleKey {
  id: string;
  organizationId: OrganizationId | null;
}

/**
 * No `save`: a role's description and its permissions are edited apart, so a
 * copy loaded earlier may not be written back over it. An edit is `edit`.
 */
export interface RoleRepositoryPort extends Omit<RepositoryPort<RoleEntity>, 'save'> {
  /**
   * Applies `change` to the role as it is now, holding its row until the result
   * and the authorization version that covers it are committed together. What
   * `change` reads is current, so a rule about the permissions is judged on
   * those it replaces; when it throws, nothing is written and no version moves.
   * `None` when there is no such role there. The caller has already looked the
   * role up in its scope and asked who may modify it, and hands that role.
   */
  edit(role: RoleKey, change: (role: RoleEntity) => void): Promise<Option<RoleEntity>>;
  findOneById(id: string, organizationId?: OrganizationId | null): Promise<Option<RoleEntity>>;
  findOneByName(name: string, organizationId?: OrganizationId | null): Promise<Option<RoleEntity>>;
  findByIds(ids: string[], organizationId?: OrganizationId | null): Promise<RoleEntity[]>;
  /** Every global role (`organizationId IS NULL`): the platform and system roles. */
  findGlobal(): Promise<RoleEntity[]>;
  findRoles(params: FindRolesParams): Promise<Paginated<RoleEntity>>;
}

/** What a module that grants a system role reads of the roles: one, by its name. */
export type RoleByNameReader = Pick<RoleRepositoryPort, 'findOneByName'>;
