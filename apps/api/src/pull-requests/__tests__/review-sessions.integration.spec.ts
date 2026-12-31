import { randomUUID } from 'node:crypto';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { newId } from '@oppenheimer/backend-ddd';
import type { OrganizationId, UserId } from '@oppenheimer/shared';
import { DataSource } from 'typeorm';
import { useTestDatabase } from '../../__tests__/integration-services';
import { ReviewSessionOrmEntity } from '../database/review-session.orm-entity';
import { ReviewSessionRepository } from '../database/review-session.repository';

/**
 * The review sessions Analytics' GitHub tab counts: the caller's own, started
 * in the period on the repositories it reads, newest first, whatever state
 * their sessions are in now, and never another person's or workspace's.
 */
describe('review sessions over a period (integration)', () => {
  let dataSource: DataSource;
  let reviews: ReviewSessionRepository;

  const organizationId = newId<OrganizationId>();
  const otherOrganizationId = randomUUID();
  const userId = newId<UserId>();
  const otherUserId = randomUUID();
  const hostId = randomUUID();
  const installations = new Map<string, string>();
  let githubInstallationId = 9_000;

  const scope: AccessScope = {
    userId,
    organizationId,
    teamIds: [],
    grants: new Map(),
    bypass: false,
  };

  async function reviewStarted(input: {
    organization?: string;
    user?: string;
    githubRepoId?: number;
    number: number;
    at: string;
    state?: string;
  }): Promise<string> {
    const organization = input.organization ?? organizationId;
    const sessionId = randomUUID();
    const projectId = randomUUID();
    await dataSource.query(
      `INSERT INTO "project" ("id", "organizationId", "name", "slug") VALUES ($1, $2, 'web', $3)`,
      [projectId, organization, `web-${projectId.slice(0, 8)}`],
    );
    await dataSource.query(
      `INSERT INTO "work_session"
         ("id", "organizationId", "projectId", "createdByUserId", "hostId", "name", "slug", "agent", "state")
       VALUES ($1, $2, $3, $4, $5, 'review', $6, 'claude-code', $7)`,
      [
        sessionId,
        organization,
        projectId,
        input.user ?? userId,
        hostId,
        `r-${sessionId.slice(0, 8)}`,
        input.state ?? 'open',
      ],
    );
    await dataSource.query(
      `INSERT INTO "pull_request_review_session"
         ("sessionId", "organizationId", "userId", "installationId", "githubRepoId", "number",
          "repository", "title", "headRef", "createdAt")
       VALUES ($1, $2, $3, $4, $5, $6, 'acme/web', 'Fix the parser', 'fix/parser', $7)`,
      [
        sessionId,
        organization,
        input.user ?? userId,
        installations.get(organization),
        String(input.githubRepoId ?? 42),
        input.number,
        input.at,
      ],
    );
    return sessionId;
  }

  beforeAll(async () => {
    const db = await useTestDatabase();
    dataSource = new DataSource({
      type: 'postgres',
      url: db.url,
      entities: [ReviewSessionOrmEntity],
      synchronize: false,
    });
    await dataSource.initialize();
    reviews = new ReviewSessionRepository(dataSource.getRepository(ReviewSessionOrmEntity));

    for (const id of [userId, otherUserId]) {
      await dataSource.query(
        `INSERT INTO "user" ("id", "email", "name", "firstName", "lastName", "emailVerified")
         VALUES ($1, $2, 'Ana', 'Ana', 'Díaz', false)`,
        [id, `${id}@example.com`],
      );
    }
    await dataSource.query(
      `INSERT INTO "host" ("id", "ownerUserId", "name", "publicKey", "publicKeyFingerprint")
       VALUES ($1, $2, 'devbox', 'key', $3)`,
      [hostId, userId, randomUUID()],
    );
    for (const organization of [organizationId, otherOrganizationId]) {
      await dataSource.query(
        `INSERT INTO "organization" ("id", "name", "slug") VALUES ($1, 'Acme', $2)`,
        [organization, `acme-${organization.slice(0, 8)}`],
      );
      const installationId = randomUUID();
      githubInstallationId += 1;
      await dataSource.query(
        `INSERT INTO "github_installation"
           ("id", "organizationId", "githubInstallationId", "accountLogin", "accountType",
            "repositorySelection", "installedByUserId")
         VALUES ($1, $2, $3, 'acme', 'Organization', 'all', $4)`,
        [installationId, organization, githubInstallationId, userId],
      );
      installations.set(organization, installationId);
    }
  }, 180000);

  afterAll(async () => {
    await dataSource?.destroy();
  });

  const window = {
    from: new Date('2026-12-01T00:00:00Z'),
    to: new Date('2026-12-07T00:00:00Z'),
    githubRepoIds: ['42'],
  };

  it('lists the caller’s reviews started in the period on the repositories read, newest first, closed ones too', async () => {
    const older = await reviewStarted({ number: 1, at: '2026-12-02T10:00:00Z' });
    const closed = await reviewStarted({
      number: 2,
      at: '2026-12-03T10:00:00Z',
      state: 'resolved',
    });
    await reviewStarted({ number: 3, at: '2026-11-20T10:00:00Z' });
    await reviewStarted({ number: 4, at: '2026-12-03T11:00:00Z', githubRepoId: 77 });
    await reviewStarted({ number: 5, at: '2026-12-03T12:00:00Z', user: otherUserId });
    await reviewStarted({
      number: 6,
      at: '2026-12-03T12:00:00Z',
      organization: otherOrganizationId,
    });

    const read = await reviews.startedIn(scope, window, { limit: 10, after: null });

    expect(read.items.map((review) => review.sessionId)).toEqual([closed, older]);
    expect(read.items[0]).toMatchObject({ githubRepoId: 42, number: 2, repository: 'acme/web' });
    expect(read.next).toBeNull();
  });

  // Analytics reads every review in batches: a batch that resumed on a
  // millisecond would skip the reviews sharing it, and one that resumed on
  // the time alone would skip or repeat the ones started together.
  it('reads the period batch after batch, each review once, ties on the start included', async () => {
    const period = {
      from: new Date('2026-12-10T00:00:00Z'),
      to: new Date('2026-12-11T00:00:00Z'),
      githubRepoIds: ['42'],
    };
    const started = [
      await reviewStarted({ number: 10, at: '2026-12-10T10:00:00.123456Z' }),
      await reviewStarted({ number: 11, at: '2026-12-10T10:00:00.123456Z' }),
      await reviewStarted({ number: 12, at: '2026-12-10T10:00:00.123457Z' }),
      await reviewStarted({ number: 13, at: '2026-12-10T09:00:00Z' }),
    ];

    const seen: string[] = [];
    let batch = await reviews.startedIn(scope, period, { limit: 1, after: null });
    seen.push(...batch.items.map((review) => review.sessionId));
    while (batch.next) {
      batch = await reviews.startedIn(scope, period, { limit: 1, after: batch.next });
      seen.push(...batch.items.map((review) => review.sessionId));
    }

    expect(seen).toHaveLength(4);
    expect(new Set(seen)).toEqual(new Set(started));
    expect(seen[0]).toBe(started[2]);
    expect(seen[3]).toBe(started[3]);
  });
});
