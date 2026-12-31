import type { AccessScope } from '@oppenheimer/backend-authz';
import { Duration, Time } from '@oppenheimer/backend-core';
import { newId } from '@oppenheimer/backend-ddd';
import type { OrganizationId, UserId } from '@oppenheimer/shared';
import { DataSource } from 'typeorm';
import { useTestDatabase } from '../../__tests__/integration-services';
import { PullRequestOrmEntity } from '../database/pull-request.orm-entity';
import { PullRequestRepository } from '../database/pull-request.repository';
import type {
  PullRequestQueueFilter,
  StoredPullRequest,
} from '../database/pull-request.repository.port';
import { PullRequestQueueMapper } from '../database/pull-request-queue.mapper';
import { PullRequestRepositorySyncOrmEntity } from '../database/pull-request-repository-sync.orm-entity';
import { WatchedRepositoryOrmEntity } from '../database/watched-repository.orm-entity';
import { WatchedRepositoryRepository } from '../database/watched-repository.repository';
import { scopeOf as scopeOfPull } from '../domain/pull-request-merge.policy';
import { SCOPE_CASES } from './pull-request-scope.spec-support';
import { REPO, storedPull } from './stored-pull-request.spec-support';

/**
 * The stored queue (`1797717234717-StorePullRequests`) on Postgres: a page
 * in the queue's order with every count from the same rows, whose a pull
 * request is decided against the reader, a search whose `%` and `_` are
 * literal, writes no older answer can undo, the reconcile's passes, the sync's
 * bookkeeping, and a workspace that reads nothing of another's.
 */
describe('stored pull requests (integration)', () => {
  let dataSource: DataSource;
  let pulls: PullRequestRepository;
  let watches: WatchedRepositoryRepository;
  let organizationId: OrganizationId;
  let installationId: string;
  let userId: UserId;

  const scopeOf = (organization: OrganizationId, user = userId): AccessScope => ({
    userId: user,
    organizationId: organization,
    teamIds: [],
    grants: new Map(),
    bypass: false,
  });

  beforeAll(async () => {
    const db = await useTestDatabase();
    dataSource = new DataSource({
      type: 'postgres',
      url: db.url,
      entities: [
        PullRequestOrmEntity,
        PullRequestRepositorySyncOrmEntity,
        WatchedRepositoryOrmEntity,
      ],
      synchronize: false,
    });
    await dataSource.initialize();
    pulls = new PullRequestRepository(
      dataSource.getRepository(PullRequestOrmEntity),
      dataSource.getRepository(PullRequestRepositorySyncOrmEntity),
      new PullRequestQueueMapper(),
    );
    watches = new WatchedRepositoryRepository(dataSource.getRepository(WatchedRepositoryOrmEntity));
  }, 180000);

  afterAll(async () => {
    await dataSource?.destroy();
  });

  async function insertOrganization(): Promise<{
    organization: OrganizationId;
    installation: string;
  }> {
    const organization = newId<OrganizationId>();
    await dataSource.query(
      `INSERT INTO "organization" ("id", "name", "slug") VALUES ($1, 'Acme', $2)`,
      [organization, `acme-${organization.slice(0, 8)}`],
    );
    const [{ id: installation }] = await dataSource.query(
      `INSERT INTO github_installation ("organizationId", "githubInstallationId", "accountLogin", "accountType", "repositorySelection", "installedByUserId")
       VALUES ($1, $2, 'acme', 'Organization', 'all', $3) RETURNING id`,
      [organization, Math.floor(Math.random() * 1e9), userId],
    );
    return { organization, installation };
  }

  beforeEach(async () => {
    userId = newId();
    await dataSource.query(
      `INSERT INTO "user" ("id", "name", "email", "firstName", "lastName")
       VALUES ($1, 'Ana', $2, 'Ana', 'Díaz')`,
      [userId, `${userId}@example.com`],
    );
    ({ organization: organizationId, installation: installationId } = await insertOrganization());
  });

  const pull = (number: number, over: Partial<StoredPullRequest> = {}) =>
    storedPull(number, {
      organizationId,
      address: { kind: 'installation', installationId, githubRepoId: REPO },
      ...over,
    });

  const filter = (over: Partial<PullRequestQueueFilter> = {}): PullRequestQueueFilter => ({
    queue: 'all',
    page: 1,
    limit: 25,
    githubRepoIds: [REPO],
    viewerLogin: 'ana',
    ...over,
  });

  const numbers = async (over: Partial<PullRequestQueueFilter> = {}) =>
    (await pulls.page(scopeOf(organizationId), filter(over))).rows.map((row) => row.pull.number);

  const hoursAgo = (hours: number) => Time.now().subtract(Duration.hours(hours)).toDate();

  it('pages deepest lane first and longest wait first, with the total across pages', async () => {
    await pulls.upsert([
      pull(1, { lane: 'quick', openedAt: hoursAgo(90) }),
      pull(2, { lane: 'deep', openedAt: hoursAgo(1) }),
      pull(3, { lane: 'medium', openedAt: hoursAgo(10) }),
      pull(4, { lane: 'deep', openedAt: hoursAgo(20) }),
      pull(5, { lane: 'quick', openedAt: hoursAgo(5) }),
    ]);

    expect(await numbers({ limit: 2 })).toEqual([4, 2]);
    expect(await numbers({ limit: 2, page: 2 })).toEqual([3, 1]);
    const last = await pulls.page(scopeOf(organizationId), filter({ limit: 2, page: 3 }));
    expect(last.rows.map((row) => row.pull.number)).toEqual([5]);
    expect(last.total).toBe(5);
  });

  it('decides whose each one is in SQL exactly as scopeOf does, case by case', async () => {
    // One rule in two renderings: a case decided one way here and another for
    // a pull request read live put it in a different scope on every page and count.
    await pulls.upsert(SCOPE_CASES.map((one, index) => pull(index + 1, one.pull)));
    const viewers = [...new Set(SCOPE_CASES.map((one) => one.viewer))];
    const decided = new Map<string | null, Map<number, string>>();
    for (const viewer of viewers) {
      const page = await pulls.page(
        scopeOf(organizationId),
        filter({ viewerLogin: viewer, limit: 100 }),
      );
      decided.set(viewer, new Map(page.rows.map((row) => [row.pull.number, row.scope])));
    }

    const answers = SCOPE_CASES.map((one, index) => ({
      name: one.name,
      sql: decided.get(one.viewer)?.get(index + 1),
      scopeOf: scopeOfPull(one.pull, one.viewer),
      expected: one.scope,
    }));
    expect(answers).toEqual(
      SCOPE_CASES.map((one) => ({
        name: one.name,
        sql: one.scope,
        scopeOf: one.scope,
        expected: one.scope,
      })),
    );
  });

  it('decides whose each one is against the reader, and counts every scope from the same rows', async () => {
    await pulls.upsert([
      pull(1, { authorLogin: 'ana' }),
      pull(2, { headRef: 'oppenheimer/tidy-auth' }),
      pull(3, { requestedReviewers: ['bo', 'ana'] }),
      pull(4, { lane: 'deep', blocker: 'conflicts', mergeable: false }),
      pull(5, { authorLogin: 'ana', requestedReviewers: ['ana'], blocker: 'draft' }),
    ]);

    const page = await pulls.page(scopeOf(organizationId), filter({ queue: 'mine' }));
    expect(page.rows.map((row) => [row.pull.number, row.scope])).toEqual([
      [1, 'mine'],
      [2, 'mine'],
      [5, 'mine'],
    ]);
    const byScope = (scope: string) =>
      page.tallies.filter((t) => t.scope === scope).reduce((sum, t) => sum + t.count, 0);
    expect([byScope('mine'), byScope('requested'), byScope('watching')]).toEqual([3, 1, 1]);
    const mineReady = page.tallies
      .filter((t) => t.scope === 'mine')
      .reduce((sum, t) => sum + t.ready, 0);
    expect(mineReady).toBe(2);
    const watching = page.tallies.find((t) => t.scope === 'watching');
    expect(watching).toMatchObject({ lane: 'deep', count: 1, conflicts: 1, ready: 0 });
    expect(await numbers({ queue: 'requested' })).toEqual([3]);

    // Without a login only a session's branch is the reader's, and nothing is a request.
    const anonymous = await pulls.page(
      scopeOf(organizationId),
      filter({ viewerLogin: null, queue: 'all' }),
    );
    expect(
      anonymous.rows.filter((row) => row.scope !== 'watching').map((row) => row.pull.number),
    ).toEqual([2]);
  });

  it('narrows the list to a lane without narrowing the counts', async () => {
    await pulls.upsert([pull(1, { lane: 'deep' }), pull(2, { lane: 'quick' })]);

    const page = await pulls.page(scopeOf(organizationId), filter({ lane: 'quick' }));

    expect(page.rows.map((row) => row.pull.number)).toEqual([2]);
    expect(page.total).toBe(1);
    expect(page.tallies.reduce((sum, t) => sum + t.count, 0)).toBe(2);
  });

  it('searches the title, branch, repository, author and number, `%` and `_` literal', async () => {
    await pulls.upsert([
      pull(1, { title: 'Raise the limit to 100%' }),
      pull(2, { title: 'Rename user_id', headRef: 'fix/user-id' }),
      pull(3, { title: 'Rename userXid' }),
      pull(4, { authorLogin: 'Carmen' }),
      pull(120, { title: 'Unrelated' }),
    ]);

    expect(await numbers({ q: '100%' })).toEqual([1]);
    expect(await numbers({ q: '%' })).toEqual([1]);
    expect(await numbers({ q: 'user_id' })).toEqual([2]);
    expect(await numbers({ q: 'FIX/USER' })).toEqual([2]);
    expect(await numbers({ q: 'carm' })).toEqual([4]);
    expect(await numbers({ q: '#120' })).toEqual([120]);
    expect((await numbers({ q: 'acme/api' })).length).toBe(5);
    // The counts are the search's too.
    const page = await pulls.page(scopeOf(organizationId), filter({ q: 'rename' }));
    expect(page.tallies.reduce((sum, t) => sum + t.count, 0)).toBe(2);
  });

  it('reads nothing of another workspace, nor of a repository the reader does not watch', async () => {
    await pulls.upsert([pull(1), pull(2, { address: { kind: 'tokens', githubRepoId: 77 } })]);
    const other = await insertOrganization();
    await pulls.upsert([
      storedPull(9, {
        organizationId: other.organization,
        address: { kind: 'installation', installationId: other.installation, githubRepoId: REPO },
      }),
    ]);

    expect(await numbers()).toEqual([1]);
    expect(await numbers({ githubRepoIds: [REPO, 77] })).toEqual([1, 2]);
    const theirs = await pulls.page(scopeOf(other.organization), filter());
    expect(theirs.rows.map((row) => row.pull.number)).toEqual([9]);
    expect(await pulls.page(scopeOf(organizationId), filter({ githubRepoIds: [] }))).toMatchObject({
      total: 0,
    });
  });

  it('never lets an older answer undo a newer one, a close included', async () => {
    const newer = new Date('2026-12-19T10:00:00Z');
    const older = new Date('2026-12-19T09:00:00Z');
    await pulls.upsert([pull(1, { title: 'New title', githubUpdatedAt: newer })]);
    await pulls.upsert([pull(1, { title: 'Old title', githubUpdatedAt: older })]);
    expect((await pulls.page(scopeOf(organizationId), filter())).rows[0]?.pull.title).toBe(
      'New title',
    );

    // A cached listing from before the close does not bring it back.
    await pulls.close(organizationId, REPO, 1, new Date('2026-12-19T11:00:00Z'));
    expect(await numbers()).toEqual([]);
    await pulls.upsert([pull(1, { githubUpdatedAt: newer })]);
    expect(await numbers()).toEqual([]);

    // A late `closed` does not hide a reopen GitHub answered after it.
    await pulls.upsert([pull(1, { githubUpdatedAt: new Date('2026-12-19T12:00:00Z') })]);
    expect(await numbers()).toEqual([1]);
    await pulls.close(organizationId, REPO, 1, new Date('2026-12-19T11:30:00Z'));
    expect(await numbers()).toEqual([1]);
  });

  it('says when a close found no row, so a close before the first reconcile is not lost', async () => {
    // The first reconcile read it open; it closed before the reconcile stored it.
    const openRead = new Date('2026-12-19T09:00:00Z');
    const closedAt = new Date('2026-12-19T10:00:00Z');

    expect(await pulls.close(organizationId, REPO, 1, closedAt)).toBe(false);
    // The caller's refresh reads it again and stores it closed ...
    await pulls.upsert([pull(1, { githubUpdatedAt: closedAt, closedAt })]);
    // ... so the reconcile's older open answer, stored after, loses.
    await pulls.upsert([pull(1, { githubUpdatedAt: openRead })]);
    expect(await numbers()).toEqual([]);

    // A row there, even one a newer answer keeps, is no reason to read again.
    expect(await pulls.close(organizationId, REPO, 1, openRead)).toBe(true);
  });

  it('reconciles a pass: writes, marks the listed as seen, and removes nothing until the walk ends', async () => {
    const walkStartedAt = new Date();
    const before = Time.fromDate(walkStartedAt).subtract(Duration.minutes(1)).toDate();
    await pulls.upsert([
      pull(1, { syncedAt: before }),
      pull(2, { syncedAt: before }),
      pull(3, { syncedAt: before, closedAt: before }),
      // A webhook's refresh brought this in while the walk was reading.
      pull(4, { syncedAt: Time.fromDate(walkStartedAt).add(Duration.seconds(1)).toDate() }),
    ]);
    const pass = (rows: StoredPullRequest[], listed: number[], sweepBefore: Date | null) =>
      pulls.reconcile({
        organizationId,
        githubRepoId: REPO,
        rows,
        listed,
        writtenAt: Time.fromDate(walkStartedAt).add(Duration.seconds(2)).toDate(),
        sweepBefore,
      });

    // A stretch cut short: 1 listed but not read again, 5 new; 2 and 3 not reached yet.
    const readAt = Time.fromDate(walkStartedAt).add(Duration.seconds(2)).toDate();
    const gaps = [{ what: 'checks' as const, refusal: 'rate_limited' as const }];
    await pass([pull(5, { syncedAt: readAt, readAt, gaps })], [1, 5], null);
    expect(await numbers()).toEqual([1, 2, 4, 5]);
    const versions = await pulls.storedVersionsForSystem(organizationId, REPO);
    expect([...versions.keys()].sort()).toEqual([1, 2, 3, 4, 5]);
    // Read in this walk is what 5 is; 1 was only listed, so the walk still reads it.
    expect(versions.get(5)?.readAt).toEqual(readAt);
    expect(versions.get(1)?.readAt).toEqual(pull(1).readAt);
    // What GitHub said "not now" to comes back, so the walk reads 5 again.
    expect(versions.get(5)?.gapRefusals).toEqual(['rate_limited']);
    expect(versions.get(1)?.gapRefusals).toEqual([]);

    // The last stretch lists nothing more: what no pass listed goes, the tombstone too.
    await pass([], [], walkStartedAt);
    expect(await numbers()).toEqual([1, 4, 5]);
    const [{ count }] = await dataSource.query(
      `SELECT count(*)::int AS count FROM pull_request WHERE "organizationId" = $1`,
      [organizationId],
    );
    expect(count).toBe(3);
  });

  it('stores a branch name longer than a varchar would take, in the batch with the rest', async () => {
    await pulls.upsert([pull(1, { headRef: `feature/${'x'.repeat(400)}` }), pull(2)]);

    expect(await numbers()).toEqual([1, 2]);
  });

  it('reports the gaps GitHub left once each, over the rows the page reads', async () => {
    await pulls.upsert([
      pull(1, { gaps: [{ what: 'checks', refusal: 'forbidden' }] }),
      pull(2, {
        gaps: [
          { what: 'checks', refusal: 'forbidden' },
          { what: 'files', refusal: 'failed' },
        ],
      }),
    ]);

    const page = await pulls.page(scopeOf(organizationId), filter());

    expect(page.gaps).toEqual([
      { what: 'checks', refusal: 'forbidden' },
      { what: 'files', refusal: 'failed' },
    ]);
  });

  it('keeps the sync’s books: tracked once, claimed once, recorded, and dropped with the rows', async () => {
    await pulls.track(organizationId, REPO);
    await pulls.track(organizationId, REPO);
    expect(await pulls.syncStates(scopeOf(organizationId), [REPO])).toEqual([
      { githubRepoId: REPO, syncedAt: null, refusal: null, unread: false },
    ]);
    expect(await pulls.organizationsTrackingForSystem(REPO)).toContain(organizationId);

    const now = Time.now().add(Duration.seconds(1)).toDate();
    const lease = Time.fromDate(now).add(Duration.minutes(2)).toDate();
    const claimed = await pulls.claimDue(now, lease, 1_000);
    expect(claimed).toContainEqual({ organizationId, githubRepoId: REPO });
    const again = await pulls.claimDue(now, lease, 1_000);
    expect(again).not.toContainEqual({ organizationId, githubRepoId: REPO });

    const syncedAt = new Date('2026-12-19T10:00:00Z');
    await pulls.recordSync({
      organizationId,
      githubRepoId: REPO,
      syncedAt,
      refusal: 'rate_limited',
      dueAt: lease,
      walk: {
        cursor: 'listed',
        startedAt: syncedAt,
        pending: [{ number: 7, updatedAt: 'x', unread: true }],
      },
    });
    // A pull request an earlier walk gave up on reading: the queue says one was not read.
    expect(await pulls.syncStates(scopeOf(organizationId), [REPO])).toEqual([
      { githubRepoId: REPO, syncedAt, refusal: 'rate_limited', unread: true },
    ]);
    expect(await pulls.walkForSystem(organizationId, REPO)).toEqual({
      cursor: 'listed',
      startedAt: syncedAt,
      pending: [{ number: 7, updatedAt: 'x', unread: true }],
    });
    // Another workspace reads none of it.
    const other = await insertOrganization();
    expect(await pulls.syncStates(scopeOf(other.organization), [REPO])).toEqual([]);

    await pulls.upsert([pull(1, { headSha: 'abc' }), pull(2, { headSha: 'abc' }), pull(3)]);
    expect((await pulls.numbersAtHeadForSystem(organizationId, REPO, 'abc')).sort()).toEqual([
      1, 2,
    ]);

    // Someone watches it again before the unwatch's drop runs: nothing goes.
    await watches.watch(scopeOf(organizationId), { kind: 'tokens', githubRepoId: REPO });
    await pulls.dropRepository(organizationId, REPO);
    expect(await numbers()).toEqual([1, 2, 3]);
    expect(await pulls.syncStates(scopeOf(organizationId), [REPO])).toHaveLength(1);

    await watches.unwatch(scopeOf(organizationId), { kind: 'tokens', githubRepoId: REPO });
    await pulls.dropRepository(organizationId, REPO);
    expect(await numbers()).toEqual([]);
    expect(await pulls.syncStates(scopeOf(organizationId), [REPO])).toEqual([]);
    expect(await pulls.organizationsTrackingForSystem(REPO)).not.toContain(organizationId);
  });

  it('reads a repository through an installation’s watch before a token’s', async () => {
    const tokenUser = userId;
    await watches.watch(scopeOf(organizationId, tokenUser), { kind: 'tokens', githubRepoId: REPO });
    expect(await watches.readerForSystem(organizationId, REPO)).toEqual({
      userId: tokenUser,
      address: { kind: 'tokens', githubRepoId: REPO },
    });

    await watches.watch(scopeOf(organizationId), {
      kind: 'installation',
      installationId,
      githubRepoId: REPO,
    });
    expect((await watches.readerForSystem(organizationId, REPO))?.address).toEqual({
      kind: 'installation',
      installationId,
      githubRepoId: REPO,
    });
    expect(await watches.readerForSystem(organizationId, 999)).toBeNull();
  });

  it('refuses a lane the checks do not list, and a row pointing at another workspace’s installation', async () => {
    await pulls.upsert([pull(1)]);
    await expect(
      dataSource.query(`UPDATE pull_request SET lane = 'slow' WHERE "organizationId" = $1`, [
        organizationId,
      ]),
    ).rejects.toThrow(/CHK_pull_request_lane/);
    const other = await insertOrganization();
    await expect(
      pulls.upsert([
        pull(2, {
          address: { kind: 'installation', installationId: other.installation, githubRepoId: REPO },
        }),
      ]),
    ).rejects.toThrow(/FK_pull_request_installation/);
  });
});
