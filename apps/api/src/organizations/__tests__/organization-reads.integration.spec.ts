import { randomUUID } from 'node:crypto';
import { newId } from '@oppenheimer/backend-ddd';
import type { OrganizationId, UserId } from '@oppenheimer/shared';
import { DataSource } from 'typeorm';
import { testId } from '../../__tests__/ids.spec-support';
import { createTestDatabase } from '../../__tests__/integration-services';
import { RoleOrmEntity } from '../../roles/database/role.orm-entity';
import { UserRoleOrmEntity } from '../../roles/database/user-role.orm-entity';
import { UserOrmEntity } from '../../users/database/user.orm-entity';
import { InvitationOrmEntity } from '../database/invitation.orm-entity';
import { InvitationRepository } from '../database/invitation.repository';
import { MemberOrmEntity } from '../database/member.orm-entity';
import { MemberRepository } from '../database/member.repository';
import { OrganizationOrmEntity } from '../database/organization.orm-entity';
import { OrganizationRepository } from '../database/organization.repository';
import { TeamOrmEntity } from '../database/team.orm-entity';
import { TeamMemberOrmEntity } from '../database/team-member.orm-entity';

/**
 * What a person reads of the organizations they are in, on Postgres: the SQL
 * that keeps another tenant's rows out of the lists, and the members' search
 * and role filter. The shape of each row is `organization.mapper.spec.ts`.
 */
describe('reading organizations and members (integration)', () => {
  let dataSource: DataSource;
  let organizations: OrganizationRepository;
  let members: MemberRepository;

  beforeAll(async () => {
    const { url } = await createTestDatabase();
    dataSource = await new DataSource({
      type: 'postgres',
      url,
      entities: [
        InvitationOrmEntity,
        MemberOrmEntity,
        OrganizationOrmEntity,
        RoleOrmEntity,
        TeamMemberOrmEntity,
        TeamOrmEntity,
        UserOrmEntity,
        UserRoleOrmEntity,
      ],
    }).initialize();
    organizations = new OrganizationRepository(
      dataSource.getRepository(OrganizationOrmEntity),
      dataSource.getRepository(TeamOrmEntity),
      dataSource.getRepository(TeamMemberOrmEntity),
    );
    members = new MemberRepository(
      dataSource.getRepository(MemberOrmEntity),
      dataSource.getRepository(UserOrmEntity),
    );
  }, 180000);

  afterAll(async () => {
    await dataSource?.destroy();
  });

  async function seedUser(name = 'Ada'): Promise<UserId> {
    const id = newId<UserId>();
    await dataSource.query(
      `INSERT INTO "user" ("id", "name", "email", "firstName", "lastName")
       VALUES ($1, $2, $3, $2, 'L')`,
      [id, name, `${id}@example.com`],
    );
    return id;
  }

  async function seedOrganization(...userIds: UserId[]): Promise<OrganizationId> {
    const id = newId<OrganizationId>();
    await dataSource.query(
      `INSERT INTO "organization" ("id", "name", "slug") VALUES ($1, 'Acme', $2)`,
      [id, `acme-${id}`],
    );
    for (const userId of userIds) {
      await dataSource.query(
        `INSERT INTO "member" ("id", "organizationId", "userId", "role") VALUES ($1, $2, $3, 'member')`,
        [randomUUID(), id, userId],
      );
    }
    return id;
  }

  async function seedTeam(organizationId: OrganizationId, ...userIds: UserId[]): Promise<string> {
    const id = randomUUID();
    await dataSource.query(
      `INSERT INTO "team" ("id", "name", "organizationId") VALUES ($1, 'Core', $2)`,
      [id, organizationId],
    );
    for (const userId of userIds) {
      await dataSource.query(
        `INSERT INTO "teamMember" ("id", "teamId", "userId") VALUES ($1, $2, $3)`,
        [randomUUID(), id, userId],
      );
    }
    return id;
  }

  /** A role called `name`, held by `userId` in `organizationId`, or everywhere when null. */
  async function assignRole(name: string, userId: UserId, organizationId: OrganizationId | null) {
    const id = randomUUID();
    await dataSource.query(
      `INSERT INTO "role" ("id", "name", "description", "isSystem", "permissions", "organizationId")
       VALUES ($1, $2, '', false, '[]', $3)`,
      [id, name, organizationId],
    );
    await dataSource.query(
      `INSERT INTO "user_role" ("userId", "roleId", "organizationId") VALUES ($1, $2, $3)`,
      [userId, id, organizationId],
    );
    return id;
  }

  const idsOf = (rows: readonly { id: string }[]) => rows.map((row) => row.id).sort();

  it('lists a person’s invitations, and only those to the organizations their credential is pinned to', async () => {
    const inviter = await seedUser();
    const [acme, globex] = [await seedOrganization(inviter), await seedOrganization(inviter)];
    for (const organizationId of [acme, globex]) {
      await dataSource.query(
        `INSERT INTO "invitation" ("id", "organizationId", "email", "role", "status", "inviterId", "expiresAt")
         VALUES ($1, $2, 'grace@example.com', 'member', 'pending', $3, now() + interval '1 day')`,
        [randomUUID(), organizationId, inviter],
      );
    }
    const invitations = new InvitationRepository(dataSource.getRepository(InvitationOrmEntity));
    const seenBy = async (allowed: readonly string[] | null) => {
      const page = await invitations.findPendingForEmail(
        { email: 'Grace@example.com', allowed },
        { limit: 10 },
      );
      expect(page.total).toBe(page.items.length);
      return page.items.map(({ organizationId }) => organizationId).sort();
    };

    expect(await seenBy(null)).toEqual([acme, globex].sort());
    expect(await seenBy([globex])).toEqual([globex]);
    expect(await seenBy([])).toEqual([]);
  });

  it('lists the organizations a person is in, and only those their credential is pinned to', async () => {
    const [ada, grace] = [await seedUser(), await seedUser()];
    const mine = [await seedOrganization(testId(ada)), await seedOrganization(ada, grace)];
    const theirs = await seedOrganization(testId(grace));

    const all = await organizations.findOrganizationsOf(
      { userId: ada, allowed: null },
      { limit: 1 },
    );
    const rest = await organizations.findOrganizationsOf(
      { userId: ada, allowed: null },
      { limit: 1, after: all.next ?? undefined },
    );
    expect(idsOf([...all.items, ...rest.items])).toEqual([...mine].sort());
    expect(all.total).toBe(2);

    // A pin grants nothing: an organization it names and the person is not in stays out.
    const pinned = await organizations.findOrganizationsOf(
      { userId: ada, allowed: [mine[1], theirs] },
      { limit: 10 },
    );
    expect(idsOf(pinned.items)).toEqual([mine[1]]);
    expect(pinned.total).toBe(1);

    const none = await organizations.findOrganizationsOf(
      { userId: ada, allowed: [] },
      { limit: 10 },
    );
    expect(none).toMatchObject({ items: [], total: 0 });
  });

  // Breaks when the place in the team is enough: someone removed from an
  // organization would go on reading the names of its workspaces.
  it('leaves out a workspace of an organization the person has left', async () => {
    const ada = await seedUser();
    const [joined, left] = [await seedOrganization(ada), await seedOrganization()];
    const team = await seedTeam(testId(joined), ada);
    await seedTeam(joined);
    await seedTeam(testId(left), ada);

    const read = (allowed: string[] | null) =>
      organizations.findWorkspacesOf({ userId: ada, allowed }, { limit: 10 });

    expect(idsOf((await read(null)).items)).toEqual([team]);
    expect((await read([left])).items).toEqual([]);
  });

  it('lists the workspaces of one organization', async () => {
    const [mine, theirs] = [await seedOrganization(), await seedOrganization()];
    const team = await seedTeam(testId(mine));
    await seedTeam(testId(theirs));

    const page = await organizations.findWorkspacesIn(mine, { limit: 10 });

    expect(idsOf(page.items)).toEqual([team]);
  });

  it('finds a membership only in the organization it is in', async () => {
    const ada = await seedUser();
    const [mine, other] = [await seedOrganization(ada), await seedOrganization()];
    const found = (await members.findMembership(testId(mine), ada)).unwrap();

    expect(found.userId).toBe(ada);
    expect((await members.findMembershipById(mine, found.id)).isSome()).toBe(true);
    expect((await members.findMembership(testId(other), ada)).isNone()).toBe(true);
    expect((await members.findMembershipById(other, found.id)).isNone()).toBe(true);
  });

  it.each([
    ['%', 'Ada 100%'],
    ['_', 'Ada_L'],
    ['\\', 'Ada\\L'],
  ])('reads "%s" in a search as itself, not as a wildcard', async (search, name) => {
    const [match, plain] = [await seedUser(name), await seedUser('Grace')];
    const organizationId = await seedOrganization(testId(match), plain);

    const found = await members.findMembers(organizationId, { search });

    expect(found.map((member) => member.userId)).toEqual([match]);
  });

  // Breaks when an assignment counts wherever it was made: a role held in one
  // organization would list its holder under that role in another.
  it('matches a role held here or everywhere, never one held in another organization', async () => {
    const [here, everywhere, elsewhere] = [await seedUser(), await seedUser(), await seedUser()];
    const organizationId = await seedOrganization(testId(here), everywhere, elsewhere);
    const other = await seedOrganization(testId(elsewhere));
    const name = `Reviewer ${randomUUID()}`;
    const roleIds = [
      await assignRole(name, here, organizationId),
      await assignRole(name, testId(everywhere), null),
      await assignRole(name, elsewhere, other),
    ];

    const byRole = await members.findMembers(organizationId, { roleIds });
    const byName = await members.findMembers(organizationId, { search: name.toLowerCase() });

    for (const found of [byRole, byName]) {
      expect(found.map((member) => member.userId).sort()).toEqual([here, everywhere].sort());
    }
  });
});
