import { randomUUID } from 'node:crypto';
import { newId } from '@oppenheimer/backend-ddd';
import type { OrganizationId, UserId } from '@oppenheimer/shared';
import { DataSource } from 'typeorm';
import { createTestDatabase } from '../../__tests__/integration-services';
import { MemberOrmEntity } from '../../organizations/database/member.orm-entity';
import { TeamOrmEntity } from '../../organizations/database/team.orm-entity';
import { TeamMemberOrmEntity } from '../../organizations/database/team-member.orm-entity';
import { RoleOrmEntity } from '../../roles/database/role.orm-entity';
import { PrincipalRepository } from '../database/principal.repository';

/**
 * `PrincipalRepository` against the migrated schema: the tenant half of every
 * grant. The regressions: a team of another organization reaching the caller's
 * scope (`teamMember` names no organization, so only the join keeps it out), and
 * a grant accepted for a member, team or role of another organization.
 */
describe('PrincipalRepository (integration)', () => {
  let dataSource: DataSource;
  let principals: PrincipalRepository;

  const ids = {
    here: newId<OrganizationId>(),
    elsewhere: randomUUID(),
    user: newId<UserId>(),
    stranger: newId<UserId>(),
    teamHere: randomUUID(),
    teamElsewhere: randomUUID(),
    roleHere: randomUUID(),
    roleElsewhere: randomUUID(),
    roleShared: randomUUID(),
  };

  beforeAll(async () => {
    const db = await createTestDatabase();
    dataSource = new DataSource({
      type: 'postgres',
      url: db.url,
      entities: [MemberOrmEntity, TeamOrmEntity, TeamMemberOrmEntity, RoleOrmEntity],
    });
    await dataSource.initialize();
    const members = dataSource.getRepository(MemberOrmEntity);
    const teams = dataSource.getRepository(TeamOrmEntity);
    const teamMembers = dataSource.getRepository(TeamMemberOrmEntity);
    const roles = dataSource.getRepository(RoleOrmEntity);
    principals = new PrincipalRepository(members, teams, teamMembers, roles);

    await dataSource.query(
      `INSERT INTO "organization" ("id", "name", "slug")
       VALUES ($1, 'Here', 'principals-here'), ($2, 'Elsewhere', 'principals-elsewhere')`,
      [ids.here, ids.elsewhere],
    );
    await dataSource.query(
      `INSERT INTO "user" ("id", "name", "email", "firstName", "lastName")
       VALUES ($1, 'Member', 'member@example.com', 'Member', 'Here'),
              ($2, 'Stranger', 'stranger@example.com', 'Stranger', 'Elsewhere')`,
      [ids.user, ids.stranger],
    );
    await members.insert([
      { id: randomUUID(), organizationId: ids.here, userId: ids.user },
      { id: randomUUID(), organizationId: ids.elsewhere, userId: ids.stranger },
    ]);
    await teams.insert([
      { id: ids.teamHere, name: 'Here', organizationId: ids.here },
      { id: ids.teamElsewhere, name: 'Elsewhere', organizationId: ids.elsewhere },
    ]);
    await teamMembers.insert([
      { id: randomUUID(), teamId: ids.teamHere, userId: ids.user },
      { id: randomUUID(), teamId: ids.teamElsewhere, userId: ids.user },
    ]);
    await roles.insert([
      { id: ids.roleHere, name: 'here', organizationId: ids.here },
      { id: ids.roleElsewhere, name: 'elsewhere', organizationId: ids.elsewhere },
      { id: ids.roleShared, name: 'principals-shared', organizationId: null },
    ]);
  }, 180000);

  afterAll(async () => {
    await dataSource?.destroy();
  });

  it('answers the teams the user is in, of the organization asked about alone', async () => {
    await expect(principals.findTeamIdsForUser(ids.user, ids.here)).resolves.toEqual([
      ids.teamHere,
    ]);
    await expect(principals.findTeamIdsForUser(ids.stranger, ids.here)).resolves.toEqual([]);
  });

  it.each([
    ['user', ids.user, true],
    ['user', ids.stranger, false],
    ['team', ids.teamHere, true],
    ['team', ids.teamElsewhere, false],
    ['role', ids.roleHere, true],
    ['role', ids.roleShared, true],
    ['role', ids.roleElsewhere, false],
  ] as const)('a %s %s is in the organization: %s', async (type, id, expected) => {
    await expect(principals.existsInOrganization(ids.here, type, id)).resolves.toBe(expected);
  });
});
