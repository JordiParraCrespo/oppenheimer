import type { Option } from 'oxide.ts';
import type { ListPage, ListPageRequest } from '../../config/list-page';
import type { OrganizationCreatedDomainEvent } from '../domain/events/organization-created.domain-event';
import type { OrganizationDeletedDomainEvent } from '../domain/events/organization-deleted.domain-event';
import type { Organization, Workspace, WorkspaceMember } from '../domain/organization.types';

/** Whose rows to read, and the organizations their credential is pinned to; null when it is not. */
export interface OrganizationReader {
  userId: string;
  allowed: readonly string[] | null;
}

/**
 * Reads Better Auth's `organization`, `team` and `teamMember` tables, so a use
 * case can answer with what it just wrote. Those rows are written through Better
 * Auth's API, which owns them; what the app owes other modules for such a write
 * is staged here.
 */
export interface OrganizationRepositoryPort {
  findOrganization(organizationId: string): Promise<Option<Organization>>;
  findWorkspace(workspaceId: string): Promise<Option<Workspace>>;
  findWorkspaceMember(workspaceId: string, userId: string): Promise<Option<WorkspaceMember>>;

  /** One page of the organizations the reader is a member of, oldest first, and how many there are in all. */
  findOrganizationsOf(
    reader: OrganizationReader,
    page: ListPageRequest,
  ): Promise<ListPage<Organization>>;

  /** One page of the workspaces the reader is in, across the organizations they are still in. */
  findWorkspacesOf(reader: OrganizationReader, page: ListPageRequest): Promise<ListPage<Workspace>>;

  /** One page of an organization's workspaces, oldest first. */
  findWorkspacesIn(organizationId: string, page: ListPageRequest): Promise<ListPage<Workspace>>;

  /**
   * Stage `event` on the outbox for a write that Better Auth has already
   * committed. Not one transaction with it, which Better Auth's API does not
   * allow: a listener of either event covers for one that was never staged.
   */
  announce(event: OrganizationCreatedDomainEvent | OrganizationDeletedDomainEvent): Promise<void>;
}
