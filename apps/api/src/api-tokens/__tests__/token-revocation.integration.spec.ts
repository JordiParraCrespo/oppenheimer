import { randomUUID } from 'node:crypto';
import { Duration, FakeClock, Time } from '@oppenheimer/backend-core';
import { newId, OutboxService } from '@oppenheimer/backend-ddd';
import type { OrganizationId, UserId } from '@oppenheimer/shared';
import type { DataSource } from 'typeorm';
import { MemberOrmEntity } from '../../organizations/database/member.orm-entity';
import { InterleavedWrites } from '../../users/__tests__/interleaved-write.spec-support';
import { RevokeApiTokenCommand } from '../commands/revoke-api-token/revoke-api-token.command';
import { RevokeApiTokenCommandHandler } from '../commands/revoke-api-token/revoke-api-token.command-handler';
import { ApiTokenOrmEntity } from '../database/api-token.orm-entity';
import { ApiTokenRepository } from '../database/api-token.repository';
import { ApiTokenMapper } from '../database/api-tokens.mapper';
import { OrganizationMembershipRepository } from '../database/organization-membership.repository';
import { ApiTokenEntity } from '../domain/api-token.entity';

/**
 * Revoking one token, on the real repository and Postgres, with another write
 * to its row landing between the command's read and its own; the memberships a
 * mint is checked against, and the times a minted token's row holds. That a
 * revoked token stops authenticating, and the bulk revocations, are
 * `api-tokens.integration.spec.ts`.
 */
describe('revoking an API token (integration)', () => {
  const READ = /FROM "api_token"/;
  const MINTED = new Date('2026-11-01T10:00:00.000Z');
  const USED = new Date('2026-11-02T10:00:00.000Z');
  const REVOKED = Time.fromDate(new Date('2026-11-03T10:00:00.000Z'));

  let writes: InterleavedWrites;
  let ownerId: UserId;
  let tokenId: string;
  let clock: FakeClock;

  beforeAll(async () => {
    writes = await InterleavedWrites.open([ApiTokenOrmEntity, MemberOrmEntity]);
  }, 180000);

  afterAll(async () => {
    await writes?.close();
  });

  beforeEach(async () => {
    clock = new FakeClock(REVOKED);
    ownerId = await seedUser();
    tokenId = randomUUID();
    await writes.rival.query(
      `INSERT INTO "api_token" ("id", "userId", "name", "prefix", "tokenHash", "scopes", "lastUsedAt")
       VALUES ($1, $2, 'ci', 'pfx', $3, '["tokens:read"]', $4)`,
      [tokenId, ownerId, `hash-${tokenId}`, MINTED],
    );
  });

  async function seedUser(): Promise<UserId> {
    const id = newId<UserId>();
    await writes.rival.query(
      `INSERT INTO "user" ("id", "name", "email", "firstName", "lastName")
       VALUES ($1, 'Ada', $2, 'Ada', 'L')`,
      [id, `${id}@example.com`],
    );
    return id;
  }

  const repositoryOn = (on: DataSource) =>
    new ApiTokenRepository(
      on.getRepository(ApiTokenOrmEntity),
      new ApiTokenMapper(),
      new OutboxService(on),
    );

  const revokeOn = (on: DataSource, props: { userId?: UserId; tokenId?: string } = {}) =>
    new RevokeApiTokenCommandHandler(repositoryOn(on), clock).execute(
      new RevokeApiTokenCommand({ userId: ownerId, tokenId, ...props }),
    );

  const row = async (): Promise<{ revokedAt: Date | null; lastUsedAt: Date | null }> =>
    (
      await writes.rival.query(
        `SELECT "revokedAt", "lastUsedAt" FROM "api_token" WHERE "id" = $1`,
        [tokenId],
      )
    )[0];

  // After the read that finds the token, and after the one its write is decided on.
  // Breaks when the revoke writes back the copy it read: the token's last use
  // goes back to one before the request that was just served.
  it.each([0, 1])('keeps a use recorded after %i more read(s)', async (skip) => {
    await writes.during(() => revokeOn(writes.subject), {
      after: READ,
      skip,
      write: () => repositoryOn(writes.rival).touchLastUsedAt(tokenId, USED),
    });

    expect(await row()).toEqual({ revokedAt: REVOKED.toDate(), lastUsedAt: USED });
  });

  it('is announced once, under its first time, when two requests revoke at once', async () => {
    await writes.during(() => revokeOn(writes.subject), {
      after: READ,
      write: async () => {
        clock.advance(Duration.seconds(1));
        await revokeOn(writes.rival);
        clock.advance(Duration.seconds(1));
      },
    });

    expect((await row()).revokedAt).toEqual(REVOKED.add(Duration.seconds(1)).toDate());
    expect(await writes.eventsOf(tokenId)).toEqual(['ApiTokenRevokedDomainEvent']);
  });

  it('answers a repeated revoke, and changes nothing', async () => {
    await revokeOn(writes.subject);
    clock.advance(Duration.days(1));

    await expect(revokeOn(writes.subject)).resolves.toBe(tokenId);

    expect(await row()).toEqual({ revokedAt: REVOKED.toDate(), lastUsedAt: MINTED });
    expect(await writes.eventsOf(tokenId)).toHaveLength(1);
  });

  it('reports another account’s token as missing, and leaves it live', async () => {
    const stranger = await seedUser();

    await expect(revokeOn(writes.subject, { userId: stranger })).rejects.toMatchObject({
      code: 'TOKEN_001',
    });
    await expect(revokeOn(writes.subject, { tokenId: randomUUID() })).rejects.toMatchObject({
      code: 'TOKEN_001',
    });

    expect((await row()).revokedAt).toBeNull();
    expect(await writes.eventsOf(tokenId)).toEqual([]);
  });

  // The event is what drops the token's cached session: revoked without it,
  // the row would say so while the credential kept working.
  it('leaves the token live when its event cannot be staged', async () => {
    await writes.whileTheOutboxRefuses(async () => {
      await expect(revokeOn(writes.subject)).rejects.toThrow(/refuse_all/);
    });

    expect((await row()).revokedAt).toBeNull();
  });

  // Breaks when the row's times are the database's: a token then says it was
  // created at another moment than the one its lifetime is counted from.
  it('stores a minted token as created at the instant it was issued', async () => {
    const { token } = ApiTokenEntity.issue({
      userId: ownerId,
      name: 'ci',
      scopes: ['tokens:read'],
      now: MINTED,
    });
    await repositoryOn(writes.subject).insertWithinLimit(token, 50, MINTED);

    const [stored] = await writes.rival.query(
      `SELECT "createdAt", "updatedAt", "issuedAt" FROM "api_token" WHERE "id" = $1`,
      [token.id],
    );
    expect(stored).toEqual({ createdAt: MINTED, updatedAt: MINTED, issuedAt: MINTED });
  });

  // Breaks when the pin is not in the query (every token goes), when it is
  // compared whole (a token pinned to two stays), or when the owner narrows it.
  it('ends every account’s tokens pinned to a deleted organization, and no other', async () => {
    const [deleted, other] = [newId<OrganizationId>(), newId<OrganizationId>()];
    const stranger = await seedUser();
    const pinned = async (userId: UserId, organizationIds: OrganizationId[] | null) => {
      const id = randomUUID();
      await writes.rival.query(
        `INSERT INTO "api_token"
           ("id", "userId", "name", "prefix", "tokenHash", "scopes", "organizationIds")
         VALUES ($1, $2, 'ci', 'pfx', $3, '["tokens:read"]', $4::jsonb)`,
        [id, userId, `hash-${id}`, organizationIds && JSON.stringify(organizationIds)],
      );
      return id;
    };
    const ended = [
      await pinned(ownerId, [deleted]),
      await pinned(ownerId, [other, deleted]),
      await pinned(stranger, [deleted]),
    ];
    await pinned(ownerId, [other]);
    await pinned(ownerId, null);
    const tokens = repositoryOn(writes.subject);

    const revoked = await tokens.revokeAllPinnedTo(deleted, REVOKED.toDate());

    expect(revoked.sort()).toEqual([...ended].sort());
    expect(await writes.eventsOf(ended[0])).toEqual(['ApiTokenRevokedDomainEvent']);
    // Delivered a second time, it finds nothing left to end.
    expect(await tokens.revokeAllPinnedTo(deleted, REVOKED.toDate())).toEqual([]);
  });

  it('checks a mint against the organizations of its own account only', async () => {
    const stranger = await seedUser();
    const join = async (userId: UserId) => {
      const organizationId = randomUUID();
      await writes.rival.query(
        `INSERT INTO "organization" ("id", "name", "slug") VALUES ($1, 'Acme', $2)`,
        [organizationId, `acme-${organizationId}`],
      );
      await writes.rival.query(
        `INSERT INTO "member" ("id", "organizationId", "userId", "role", "createdAt")
         VALUES ($1, $2, $3, 'member', now())`,
        [randomUUID(), organizationId, userId],
      );
      return organizationId;
    };
    const mine = [await join(ownerId), await join(ownerId)];
    await join(stranger);

    const memberships = new OrganizationMembershipRepository(
      writes.subject.getRepository(MemberOrmEntity),
    );

    expect((await memberships.findOrganizationIdsForUser(ownerId)).sort()).toEqual(mine.sort());
  });
});
