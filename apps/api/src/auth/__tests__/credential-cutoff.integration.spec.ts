import { randomUUID } from 'node:crypto';
import { newId, OutboxService } from '@oppenheimer/backend-ddd';
import type { UserId } from '@oppenheimer/shared';
import type { DataSource } from 'typeorm';
import { InterleavedWrites } from '../../users/__tests__/interleaved-write.spec-support';
import { CredentialCutoffOrmEntity } from '../database/credential-cutoff.orm-entity';
import { CredentialCutoffRepository } from '../database/credential-cutoff.repository';
import { OAuthAccessTokenOrmEntity } from '../database/oauth-access-token.orm-entity';
import { OAuthConsentOrmEntity } from '../database/oauth-consent.orm-entity';
import { OAuthGrantRepository } from '../database/oauth-grant.repository';
import { PasswordResetDomainEvent } from '../domain/events/password-reset.domain-event';

/**
 * The one transaction a password reset takes an account's credentials back in,
 * against the migrated schema: the cutoff it writes, the OAuth rows it deletes
 * and the event it stages, all of it or none, for that account and no other.
 * What the cutoff then refuses is `credential-scope.resolver.spec.ts`; the
 * reset through the running app is `oauth-grants.integration.spec.ts`.
 */
describe('the credential cutoff (integration)', () => {
  const EARLIER = new Date('2026-11-01T10:00:00.000Z');
  const LATER = new Date('2026-11-01T10:00:00.250Z');

  let writes: InterleavedWrites;
  let userId: UserId;
  let otherId: UserId;

  beforeAll(async () => {
    writes = await InterleavedWrites.open([
      CredentialCutoffOrmEntity,
      OAuthAccessTokenOrmEntity,
      OAuthConsentOrmEntity,
    ]);
  }, 180000);

  afterAll(async () => {
    await writes?.close();
  });

  beforeEach(async () => {
    userId = await seedAccount();
    otherId = await seedAccount();
  });

  /** An account with an access token, a consent, a code not yet exchanged and a reset link. */
  async function seedAccount(): Promise<UserId> {
    const id = newId<UserId>();
    const clientId = `client-${id}`;
    const { rival } = writes;
    await rival.query(
      `INSERT INTO "user" ("id", "name", "email", "firstName", "lastName")
       VALUES ($1, 'Ada', $2, 'Ada', 'L')`,
      [id, `${id}@example.com`],
    );
    await rival.query(
      `INSERT INTO "oauthApplication" ("id", "name", "clientId", "redirectUrls", "type")
       VALUES ($1, 'Editor', $2, 'http://127.0.0.1/callback', 'public')`,
      [randomUUID(), clientId],
    );
    await rival.query(
      `INSERT INTO "oauthAccessToken" ("id", "accessToken", "clientId", "userId", "scopes")
       VALUES ($1, $2, $3, $4, 'openid')`,
      [randomUUID(), `access-${id}`, clientId, id],
    );
    await rival.query(
      `INSERT INTO "oauthConsent" ("id", "clientId", "userId", "scopes", "consentGiven")
       VALUES ($1, $2, $3, 'openid', true)`,
      [randomUUID(), clientId, id],
    );
    await rival.query(
      `INSERT INTO "verification" ("id", "identifier", "value", "expiresAt")
       VALUES ($1, $2, $3, now() + interval '10 minutes'), ($4, $5, $6, now() + interval '1 hour')`,
      [
        randomUUID(),
        `code-${id}`,
        JSON.stringify({ clientId, userId: id }),
        randomUUID(),
        `reset-password:${id}`,
        id,
      ],
    );
    return id;
  }

  const resetOn = (on: DataSource, at: Date) =>
    new OAuthGrantRepository(new OutboxService(on)).revokeAllForUser(userId, at, [
      new PasswordResetDomainEvent({
        aggregateId: userId,
        userId,
        resetAt: at.toISOString(),
        reason: 'reset',
      }),
    ]);

  const cutoffOf = (id: UserId) =>
    new CredentialCutoffRepository(
      writes.rival.getRepository(CredentialCutoffOrmEntity),
    ).findCutoff(id);

  const held = async (id: string): Promise<Record<string, number>> =>
    (
      await writes.rival.query(
        `SELECT (SELECT count(*)::int FROM "oauthAccessToken" WHERE "userId" = $1::uuid) AS tokens,
                (SELECT count(*)::int FROM "oauthConsent" WHERE "userId" = $1::uuid) AS consents,
                (SELECT count(*)::int FROM "verification" WHERE "identifier" = 'code-' || $2) AS codes,
                (SELECT count(*)::int FROM "verification"
                  WHERE "identifier" = 'reset-password:' || $2) AS links`,
        [id, id],
      )
    )[0];

  it('takes back what the account granted, and nothing of another account', async () => {
    await expect(resetOn(writes.subject, LATER)).resolves.toBe(1);

    // The reset link is not a grant: its value is a bare id, not a code's JSON.
    expect(await held(userId)).toEqual({ tokens: 0, consents: 0, codes: 0, links: 1 });
    expect((await cutoffOf(userId)).unwrap()).toEqual(LATER);
    expect(await held(otherId)).toEqual({ tokens: 1, consents: 1, codes: 1, links: 1 });
    expect((await cutoffOf(otherId)).isNone()).toBe(true);
    expect(await writes.eventsOf(userId)).toEqual(['PasswordResetDomainEvent']);
  });

  // Breaks when the last write wins: the older reset, delivered late, would let
  // back in every credential issued between the two.
  it.each([
    ['the older one last', LATER, EARLIER],
    ['the newer one last', EARLIER, LATER],
  ])('keeps the later of two resets at once, %s', async (_order, first, second) => {
    await writes.during(() => resetOn(writes.subject, first), {
      after: /INSERT INTO "credential_cutoff"/,
      write: () => resetOn(writes.rival, second),
    });

    expect((await cutoffOf(userId)).unwrap()).toEqual(LATER);
  });

  it('writes no cutoff and deletes no grant when its event cannot be staged', async () => {
    await writes.whileTheOutboxRefuses(async () => {
      await expect(resetOn(writes.subject, LATER)).rejects.toThrow(/refuse_all/);
    });

    expect((await cutoffOf(userId)).isNone()).toBe(true);
    expect(await held(userId)).toEqual({ tokens: 1, consents: 1, codes: 1, links: 1 });
  });
});
