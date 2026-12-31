import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { OrganizationId, UserId } from '@oppenheimer/shared';
import { IsNull, type Repository } from 'typeorm';
import { MemberOrmEntity } from '../../organizations/database/member.orm-entity';
import { TeamOrmEntity } from '../../organizations/database/team.orm-entity';
import { TeamMemberOrmEntity } from '../../organizations/database/team-member.orm-entity';
import { RoleOrmEntity } from '../../roles/database/role.orm-entity';
import type { AccessGrantPrincipalType } from '../domain/access-grant.entity';
import type { PrincipalRepositoryPort } from './principal.repository.port';

@Injectable()
export class PrincipalRepository implements PrincipalRepositoryPort {
  constructor(
    @InjectRepository(MemberOrmEntity)
    private readonly members: Repository<MemberOrmEntity>,
    @InjectRepository(TeamOrmEntity)
    private readonly teams: Repository<TeamOrmEntity>,
    @InjectRepository(TeamMemberOrmEntity)
    private readonly teamMembers: Repository<TeamMemberOrmEntity>,
    @InjectRepository(RoleOrmEntity)
    private readonly roles: Repository<RoleOrmEntity>,
  ) {}

  /**
   * `teamMember` carries no organization, so the tenant filter has to come from
   * `team`: skipping the join would leak a team id across tenants.
   */
  async findTeamIdsForUser(userId: UserId, organizationId: OrganizationId): Promise<string[]> {
    const rows = await this.teamMembers
      .createQueryBuilder('tm')
      .innerJoin(TeamOrmEntity, 't', 't.id = tm.teamId')
      .where('tm.userId = :userId', { userId })
      .andWhere('t.organizationId = :organizationId', { organizationId })
      .select('tm.teamId', 'teamId')
      .getRawMany<{ teamId: string }>();
    return rows.map((row) => row.teamId);
  }

  async existsInOrganization(
    organizationId: OrganizationId,
    principalType: AccessGrantPrincipalType,
    principalId: string,
  ): Promise<boolean> {
    if (principalType === 'user') {
      return this.members
        .createQueryBuilder('member')
        .where('member.organizationId = :organizationId', { organizationId })
        .andWhere('member.userId = :principalId', { principalId })
        .getExists();
    }
    if (principalType === 'team') {
      return this.teams.existsBy({ organizationId, id: principalId });
    }
    // A role is addressable if it belongs to this organization, or is one of
    // the global templates every organization shares.
    const scoped = await this.roles.existsBy({ id: principalId, organizationId });
    return scoped || this.roles.existsBy({ id: principalId, organizationId: IsNull() });
  }
}
