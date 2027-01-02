import type { AccessScope } from '@oppenheimer/backend-authz';
import { newId } from '@oppenheimer/backend-ddd';
import type { OrganizationId, UserId } from '@oppenheimer/shared';
import { DataSource } from 'typeorm';
import { useTestDatabase } from '../../__tests__/integration-services';
import { CiFindingMapper } from '../database/ci-finding.mapper';
import { CiFindingOrmEntity } from '../database/ci-finding.orm-entity';
import { CiFindingRepository } from '../database/ci-finding.repository';
import { CiFindingEntity, type CiFindingProps } from '../domain/ci-finding.entity';

/**
 * What failing checks came to, filed against a pull request's head
 * (`1791005200000-AddCiFindings`): a second look at a check on the same commit
 * replaces the first and keeps its row, a push's new head starts empty, and a
 * workspace reads only its own. The checks the table holds are its own
 * contract, so a row they forbid is refused here.
 */
describe('CI findings (integration)', () => {
  let dataSource: DataSource;
  let findings: CiFindingRepository;
  let organizationId: OrganizationId;
  let userId: UserId;

  const scopeOf = (organization: OrganizationId): AccessScope => ({
    userId,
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
      entities: [CiFindingOrmEntity],
      synchronize: false,
    });
    await dataSource.initialize();
    findings = new CiFindingRepository(
      dataSource.getRepository(CiFindingOrmEntity),
      new CiFindingMapper(),
    );
  }, 180000);

  afterAll(async () => {
    await dataSource?.destroy();
  });

  async function insertOrganization(): Promise<OrganizationId> {
    const id = newId<OrganizationId>();
    await dataSource.query(
      `INSERT INTO "organization" ("id", "name", "slug") VALUES ($1, 'Acme', $2)`,
      [id, `acme-${id.slice(0, 8)}`],
    );
    return id;
  }

  beforeEach(async () => {
    organizationId = await insertOrganization();
    userId = newId();
    await dataSource.query(
      `INSERT INTO "user" ("id", "name", "email", "firstName", "lastName")
       VALUES ($1, 'Ana', $2, 'Ana', 'Díaz')`,
      [userId, `${userId}@example.com`],
    );
  });

  const finding = (over: Partial<CiFindingProps> = {}) =>
    CiFindingEntity.record({
      organizationId,
      githubRepoId: 42,
      number: 14,
      headSha: 'abc123',
      check: 'unit',
      rootCause: 'The parser rejects an empty date.',
      relation: 'this_change',
      flake: 'real',
      action: 'fix_here',
      next: 'Accept an empty date in parseDate.',
      confidence: 'high',
      evidence: ['src/date.ts:12'],
      recordedByUserId: userId,
      recordedByBotId: null,
      ...over,
    });
  const head = { githubRepoId: 42, number: 14, headSha: 'abc123' };

  it('replaces a second look at a check on the same commit, keeping its row', async () => {
    await findings.record([finding(), finding({ check: 'lint', action: 'rerun', flake: 'flake' })]);
    const before = await findings.findForHead(scopeOf(organizationId), head);
    const unitId = before.find((row) => row.check === 'unit')?.id;
    await findings.record([
      finding({ rootCause: 'A flaky clock.', flake: 'flake', action: 'rerun', confidence: 'low' }),
    ]);
    const read = await findings.findForHead(scopeOf(organizationId), head);
    expect(read.map((row) => [row.check, row.flake, row.action])).toEqual([
      ['lint', 'flake', 'rerun'],
      ['unit', 'flake', 'rerun'],
    ]);
    expect(read.find((row) => row.check === 'unit')).toMatchObject({
      id: unitId,
      rootCause: 'A flaky clock.',
      confidence: 'low',
    });
  });

  it('files a new head apart, and reads nothing of another workspace', async () => {
    await findings.record([finding(), finding({ headSha: 'def456' })]);
    expect(await findings.findForHead(scopeOf(organizationId), head)).toHaveLength(1);
    expect(
      await findings.findForHead(scopeOf(organizationId), { ...head, headSha: 'def456' }),
    ).toHaveLength(1);
    expect(await findings.findForHead(scopeOf(await insertOrganization()), head)).toEqual([]);
  });

  it('refuses a verdict the checks do not list', async () => {
    await findings.record([finding()]);
    await expect(
      dataSource.query(
        `UPDATE pull_request_ci_finding SET flake = 'maybe' WHERE "organizationId" = $1`,
        [organizationId],
      ),
    ).rejects.toThrow(/CHK_pull_request_ci_finding_flake/);
  });

  // The GitHub tab's CI panel counts a diagnosis in the period it was first
  // made, on the repositories the tab reads, in the caller's workspace alone.
  describe('over a period', () => {
    const setCreated = (check: string, headSha: string, at: string) =>
      dataSource.query(
        `UPDATE pull_request_ci_finding SET "createdAt" = $1
          WHERE "organizationId" = $2 AND "check" = $3 AND "headSha" = $4`,
        [at, organizationId, check, headSha],
      );
    const window = {
      from: new Date('2026-12-01T00:00:00Z'),
      to: new Date('2026-12-07T00:00:00Z'),
      githubRepoIds: ['42'],
    };

    beforeEach(async () => {
      await findings.record([
        finding(),
        finding({ headSha: 'def456' }),
        finding({ check: 'e2e', flake: 'flake', relation: 'unrelated' }),
        finding({ check: 'e2e', headSha: 'old' }),
        finding({ check: 'e2e', githubRepoId: 77 }),
      ]);
      await setCreated('unit', 'abc123', '2026-12-02T10:00:00Z');
      await setCreated('unit', 'def456', '2026-12-03T10:00:00Z');
      await setCreated('e2e', 'abc123', '2026-12-04T10:00:00Z');
      await setCreated('e2e', 'old', '2026-11-20T10:00:00Z');
    });

    it('counts the period’s diagnoses by check, verdict and relation', async () => {
      const tallies = await findings.tallyIn(scopeOf(organizationId), window);
      expect(
        tallies
          .map((row) => [row.check, row.flake, row.relation, row.count])
          .sort((a, b) => String(a).localeCompare(String(b))),
      ).toEqual([
        ['e2e', 'flake', 'unrelated', 1],
        ['unit', 'real', 'this_change', 2],
      ]);
      expect(await findings.tallyIn(scopeOf(await insertOrganization()), window)).toEqual([]);
    });

    // A second look keeps the first one's time, so a diagnosis does not move to the period it was revisited in.
    it('keeps a revisited diagnosis in the period it was first made', async () => {
      await findings.record([
        finding({ check: 'e2e', headSha: 'old', rootCause: 'Looked again.' }),
      ]);
      const tallies = await findings.tallyIn(scopeOf(organizationId), window);
      expect(tallies.reduce((sum, row) => sum + row.count, 0)).toBe(3);
    });

    it('lists the newest diagnoses first, as many as asked', async () => {
      const latest = await findings.latestIn(scopeOf(organizationId), window, 2);
      expect(latest.map((row) => [row.check, row.headSha])).toEqual([
        ['e2e', 'abc123'],
        ['unit', 'def456'],
      ]);
    });
  });
});
