import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ORGANIZATION_ROLES } from '@oppenheimer/shared';
import { Repository } from 'typeorm';
import type { WorkspaceLookupPort } from '../application/workspace-lookup.port';
import { MemberOrmEntity } from './member.orm-entity';
import { OrganizationOrmEntity } from './organization.orm-entity';

/**
 * The read-only adapter behind `WORKSPACE_LOOKUP`: indexed lookups with no
 * scope, because the callers already hold what names the workspace or account
 * (a session row, an attach ticket, the account being erased) and are asking
 * a fact about it.
 */
@Injectable()
export class WorkspaceLookupRepository implements WorkspaceLookupPort {
  constructor(
    @InjectRepository(OrganizationOrmEntity)
    private readonly organizations: Repository<OrganizationOrmEntity>,
    @InjectRepository(MemberOrmEntity)
    private readonly members: Repository<MemberOrmEntity>,
  ) {}

  async slugOf(organizationId: string): Promise<string | null> {
    const found = await this.organizations.findOne({
      where: { id: organizationId },
      select: { id: true, slug: true },
    });
    return found?.slug ?? null;
  }

  async isMember(organizationId: string, userId: string): Promise<boolean> {
    return this.members.exist({ where: { organizationId, userId } });
  }

  async ownedBy(userId: string): Promise<string[]> {
    const owned = await this.members.find({
      where: { userId, role: ORGANIZATION_ROLES.OWNER },
      select: { organizationId: true },
    });
    return owned.map((member) => member.organizationId);
  }

  async ownedOnlyBy(userId: string): Promise<string[]> {
    // allow(unscoped-read): one account's own memberships, asked for its erasure, whichever organizations hold them
    const owned = await this.members
      .createQueryBuilder('member')
      .select('member.organizationId', 'organizationId')
      .where('member.userId = :userId AND member.role = :owner')
      .andWhere(
        `NOT EXISTS (
           SELECT 1 FROM "member" "other"
            WHERE "other"."organizationId" = "member"."organizationId"
              AND "other"."userId" <> :userId
              AND :owner = ANY(string_to_array("other"."role", ',')))`,
      )
      .setParameters({ userId, owner: ORGANIZATION_ROLES.OWNER })
      .getRawMany<{ organizationId: string }>();
    return owned.map((member) => member.organizationId);
  }

  async ownerOf(organizationId: string): Promise<string | null> {
    const owner = await this.members.findOne({
      where: { organizationId, role: ORGANIZATION_ROLES.OWNER },
      select: { userId: true },
      order: { createdAt: 'ASC' },
    });
    return owner?.userId ?? null;
  }
}
