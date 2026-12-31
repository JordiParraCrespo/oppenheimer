import { randomUUID } from 'node:crypto';
import { newId } from '@oppenheimer/backend-ddd';
import type { OrganizationId, SessionId, UserId } from '@oppenheimer/shared';
import { DataSource } from 'typeorm';
import { useTestDatabase } from '../../__tests__/integration-services';
import { SessionAttentionRepository } from '../database/session-attention.repository';

/**
 * `SessionAttentionRepository.record` against the schema the migrations
 * build. A console resends a span's totals as they grow, and a beacon on the
 * way out can race the last regular send, so each total keeps its greatest
 * value. A span is its owner's: another person, or the same person on
 * another session, cannot write over it. A session deleted takes its time
 * with it.
 */
describe('sessions: time on a session (integration)', () => {
  let dataSource: DataSource;
  let attention: SessionAttentionRepository;
  const organizationId = newId<OrganizationId>();
  const [userId, otherUserId] = [newId<UserId>(), newId<UserId>()];
  const [sessionId, otherSessionId] = [newId<SessionId>(), newId<SessionId>()];
  const hostId = randomUUID();
  const hourStart = new Date('2026-12-04T10:00:00Z');
  const owner = { organizationId, userId, sessionId };

  const rows = (spanId: string) =>
    dataSource.query(
      `SELECT "userId", "openSeconds", "attendedSeconds" FROM "session_attention" WHERE "spanId" = $1`,
      [spanId],
    );

  beforeAll(async () => {
    const db = await useTestDatabase();
    dataSource = new DataSource({ type: 'postgres', url: db.url, synchronize: false });
    await dataSource.initialize();
    attention = new SessionAttentionRepository(dataSource);

    for (const id of [userId, otherUserId]) {
      await dataSource.query(
        `INSERT INTO "user" ("id", "email", "name", "firstName", "lastName", "emailVerified")
         VALUES ($1, $2, 'Jordi', 'Jordi', 'Parra', false)`,
        [id, `${id}@example.com`],
      );
    }
    await dataSource.query(
      `INSERT INTO "host" ("id", "ownerUserId", "name", "publicKey", "publicKeyFingerprint")
       VALUES ($1, $2, 'devbox', 'key', $3)`,
      [hostId, userId, randomUUID()],
    );
    await dataSource.query(
      `INSERT INTO "organization" ("id", "name", "slug") VALUES ($1, 'Acme', $2)`,
      [organizationId, `acme-${organizationId.slice(0, 8)}`],
    );
    const projectId = randomUUID();
    await dataSource.query(
      `INSERT INTO "project" ("id", "organizationId", "name", "slug") VALUES ($1, $2, 'web', 'web')`,
      [projectId, organizationId],
    );
    for (const id of [sessionId, otherSessionId]) {
      await dataSource.query(
        `INSERT INTO "work_session"
           ("id", "organizationId", "projectId", "createdByUserId", "hostId", "name", "slug", "agent", "state")
         VALUES ($1, $2, $3, $4, $5, 'time', $6, 'claude-code', 'open')`,
        [id, organizationId, projectId, userId, hostId, `time-${id.slice(0, 8)}`],
      );
    }
  });

  afterAll(async () => {
    await dataSource?.destroy();
  });

  it('keeps the greatest of each total, whatever order the sends arrive in', async () => {
    const spanId = randomUUID();
    const send = (openSeconds: number, attendedSeconds: number) =>
      attention.record(owner, spanId, [{ hourStart, openSeconds, attendedSeconds }]);

    await expect(send(120, 90)).resolves.toBe(true);
    await send(60, 30);
    await send(150, 60);

    expect(await rows(spanId)).toEqual([{ userId, openSeconds: 150, attendedSeconds: 90 }]);
  });

  it('refuses a span another person or another session wrote, and writes nothing', async () => {
    const spanId = randomUUID();
    await attention.record(owner, spanId, [{ hourStart, openSeconds: 60, attendedSeconds: 60 }]);

    await expect(
      attention.record({ ...owner, userId: otherUserId }, spanId, [
        { hourStart, openSeconds: 3600, attendedSeconds: 3600 },
      ]),
    ).resolves.toBe(false);
    await expect(
      attention.record({ ...owner, sessionId: otherSessionId }, spanId, [
        { hourStart, openSeconds: 3600, attendedSeconds: 3600 },
      ]),
    ).resolves.toBe(false);

    expect(await rows(spanId)).toEqual([{ userId, openSeconds: 60, attendedSeconds: 60 }]);
  });

  it('refuses attended time beyond the visible time', async () => {
    await expect(
      attention.record(owner, randomUUID(), [{ hourStart, openSeconds: 10, attendedSeconds: 20 }]),
    ).rejects.toThrow(/CHK_session_attention_seconds/);
  });

  it('goes with its session', async () => {
    const spanId = randomUUID();
    await attention.record({ ...owner, sessionId: otherSessionId }, spanId, [
      { hourStart, openSeconds: 60, attendedSeconds: 0 },
    ]);
    await dataSource.query(`DELETE FROM "work_session" WHERE "id" = $1`, [otherSessionId]);

    expect(await rows(spanId)).toEqual([]);
    await expect(
      attention.record({ ...owner, sessionId: otherSessionId }, randomUUID(), [
        { hourStart, openSeconds: 60, attendedSeconds: 0 },
      ]),
    ).resolves.toBe(false);
  });
});
