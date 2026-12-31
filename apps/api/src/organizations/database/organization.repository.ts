import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { OutboxService } from '@oppenheimer/backend-ddd';
import { None, type Option, Some } from 'oxide.ts';
import type { ObjectLiteral, Repository, SelectQueryBuilder } from 'typeorm';
import {
  byInstant,
  type ListPage,
  type ListPageRequest,
  readListPage,
} from '../../config/list-page';
import type { OrganizationCreatedDomainEvent } from '../domain/events/organization-created.domain-event';
import type { OrganizationDeletedDomainEvent } from '../domain/events/organization-deleted.domain-event';
import type { Organization, Workspace, WorkspaceMember } from '../domain/organization.types';
import { OrganizationMapper } from './organization.mapper';
import { OrganizationOrmEntity } from './organization.orm-entity';
import type {
  OrganizationReader,
  OrganizationRepositoryPort,
} from './organization.repository.port';
import { TeamOrmEntity } from './team.orm-entity';
import { TeamMemberOrmEntity } from './team-member.orm-entity';

const ORGANIZATIONS_ORDER = byInstant('organization', 'ASC');
const WORKSPACES_ORDER = byInstant('team', 'ASC');

/** The organizations `:userId` is a member of. */
const ORGANIZATIONS_OF_USER =
  'SELECT membership."organizationId" FROM member membership WHERE membership."userId" = :userId';

@Injectable()
export class OrganizationRepository implements OrganizationRepositoryPort {
  constructor(
    @InjectRepository(OrganizationOrmEntity)
    private readonly organizations: Repository<OrganizationOrmEntity>,
    @InjectRepository(TeamOrmEntity)
    private readonly teams: Repository<TeamOrmEntity>,
    @InjectRepository(TeamMemberOrmEntity)
    private readonly teamMembers: Repository<TeamMemberOrmEntity>,
    private readonly outbox: OutboxService,
  ) {}

  async findOrganization(organizationId: string): Promise<Option<Organization>> {
    const row = await this.organizations.findOne({ where: { id: organizationId } });
    return row ? Some(OrganizationMapper.toOrganization(row)) : None;
  }

  async findWorkspace(workspaceId: string): Promise<Option<Workspace>> {
    // allow(unscoped-read): asked with the id alone, after Better Auth let the caller create, rename or select that workspace in the same request
    const row = await this.teams.findOne({ where: { id: workspaceId } });
    return row ? Some(OrganizationMapper.toWorkspace(row)) : None;
  }

  async findWorkspaceMember(workspaceId: string, userId: string): Promise<Option<WorkspaceMember>> {
    const row = await this.teamMembers.findOne({ where: { teamId: workspaceId, userId } });
    return row ? Some(OrganizationMapper.toWorkspaceMember(row)) : None;
  }

  findOrganizationsOf(
    { userId, allowed }: OrganizationReader,
    page: ListPageRequest,
  ): Promise<ListPage<Organization>> {
    const query = this.organizations
      .createQueryBuilder('organization')
      .where(`organization.id IN (${ORGANIZATIONS_OF_USER})`, { userId });
    allowOnly(query, 'organization.id', allowed);
    return readListPage(query, ORGANIZATIONS_ORDER, page, OrganizationMapper.toOrganization);
  }

  findWorkspacesOf(
    { userId, allowed }: OrganizationReader,
    page: ListPageRequest,
  ): Promise<ListPage<Workspace>> {
    // A place in a team outlives the membership it came with: only teams of an
    // organization the person is still in are theirs.
    const query = this.teams
      .createQueryBuilder('team')
      .where(
        'team.id IN (SELECT place."teamId" FROM "teamMember" place WHERE place."userId" = :userId)',
        {
          userId,
        },
      )
      .andWhere(`team.organizationId IN (${ORGANIZATIONS_OF_USER})`);
    allowOnly(query, 'team.organizationId', allowed);
    return readListPage(query, WORKSPACES_ORDER, page, OrganizationMapper.toWorkspace);
  }

  findWorkspacesIn(organizationId: string, page: ListPageRequest): Promise<ListPage<Workspace>> {
    const query = this.teams
      .createQueryBuilder('team')
      .where('team.organizationId = :organizationId', { organizationId });
    return readListPage(query, WORKSPACES_ORDER, page, OrganizationMapper.toWorkspace);
  }

  announce(event: OrganizationCreatedDomainEvent | OrganizationDeletedDomainEvent): Promise<void> {
    return this.outbox.transaction((manager) => this.outbox.stageEvents(manager, [event]));
  }
}

/** The credential's restriction, in the query, so a page and its total count the same rows. */
function allowOnly<Row extends ObjectLiteral>(
  query: SelectQueryBuilder<Row>,
  column: string,
  allowed: readonly string[] | null,
): void {
  if (allowed) query.andWhere(`${column} = ANY(:allowed::uuid[])`, { allowed: [...allowed] });
}
