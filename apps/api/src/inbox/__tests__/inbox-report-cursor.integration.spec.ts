import { randomUUID } from 'node:crypto';
import { newId, OutboxMessageSchema, OutboxService } from '@oppenheimer/backend-ddd';
import {
  INBOX_REPORT_STATUSES,
  type InboxReportStatus,
  type OrganizationId,
} from '@oppenheimer/shared';
import { DataSource } from 'typeorm';
import { useTestDatabase } from '../../__tests__/integration-services';
import { InboxReportMapper } from '../database/inbox-report.mapper';
import { InboxReportOrmEntity } from '../database/inbox-report.orm-entity';
import { InboxReportRepository } from '../database/inbox-report.repository';
import { encodeInboxReportCursor } from '../domain/inbox-report-cursor.policy';
import { FindInboxReportsQuery } from '../queries/find-inbox-reports/find-inbox-reports.query';
import { FindInboxReportsQueryHandler } from '../queries/find-inbox-reports/find-inbox-reports.query-handler';

/**
 * The Inbox reports' cursor from the text a client sends to Postgres's cast: a
 * forged key is refused as a bad argument (a 400) and never as a failed query
 * (a 500), and the keys Postgres prints still walk reports a microsecond apart
 * or tied on one, each exactly once. The list has one direction, newest first.
 */
describe('inbox reports cursor (integration)', () => {
  let dataSource: DataSource;
  let handler: FindInboxReportsQueryHandler;
  let organizationId: OrganizationId;

  beforeAll(async () => {
    const db = await useTestDatabase();
    dataSource = new DataSource({
      type: 'postgres',
      url: db.url,
      entities: [InboxReportOrmEntity, OutboxMessageSchema],
      synchronize: false,
    });
    await dataSource.initialize();
    handler = new FindInboxReportsQueryHandler(
      new InboxReportRepository(
        dataSource.getRepository(InboxReportOrmEntity),
        new InboxReportMapper(),
        new OutboxService(dataSource),
      ),
    );
  }, 180000);

  afterAll(async () => {
    await dataSource?.destroy();
  });

  beforeEach(async () => {
    organizationId = newId();
    await dataSource.query(
      `INSERT INTO "organization" ("id", "name", "slug") VALUES ($1, 'Acme', $2)`,
      [organizationId, `acme-${organizationId.slice(0, 8)}`],
    );
  });

  const page = (status: InboxReportStatus, limit: number, cursor?: string) =>
    handler.execute(new FindInboxReportsQuery(organizationId, status, limit, cursor));

  it.each(['yesterday', '2026-02-31 10:00:00+00', '2026-11-01 25:00:00+00'])(
    'refuses a cursor whose key is %j before Postgres casts it, in either status',
    async (key) => {
      for (const status of INBOX_REPORT_STATUSES) {
        const forged = encodeInboxReportCursor(status, { key, id: randomUUID() });
        await expect(page(status, 2, forged)).rejects.toMatchObject({
          code: 'GENERIC.ARGUMENT_INVALID',
        });
      }
    },
  );

  it.each(INBOX_REPORT_STATUSES)(
    'walks the %s reports that share a microsecond or differ by one, each once and newest first',
    async (status) => {
      // Two ties and their neighbours, all inside one millisecond; pages of two
      // and an odd first group put page boundaries inside the ties.
      const instants = [
        '.123455',
        '.123456',
        '.123456',
        '.123456',
        '.123457',
        '.123457',
        '.123457',
      ];
      const sent: { id: string; instant: string }[] = [];
      for (const instant of instants) {
        const id = randomUUID();
        await dataSource.query(
          `INSERT INTO inbox_report (id, "organizationId", title, status, answer, "answeredAt", "createdAt")
           VALUES ($1, $2, 'A report', $3, $4, $5, $6)`,
          [
            id,
            organizationId,
            status,
            status === 'answered' ? 'Fixed' : null,
            status === 'answered' ? new Date() : null,
            `2026-11-01 10:00:00${instant}+00`,
          ],
        );
        sent.push({ id, instant });
      }
      const newestFirst = [...sent]
        .sort((a, b) => (a.instant + a.id < b.instant + b.id ? 1 : -1))
        .map((report) => report.id);

      const seen: string[] = [];
      let cursor: string | undefined;
      do {
        const { items, next } = await page(status, 2, cursor);
        expect(items.length).toBeGreaterThan(0);
        seen.push(...items.map((report) => report.id));
        cursor = next ? encodeInboxReportCursor(status, next) : undefined;
      } while (cursor && seen.length <= sent.length);

      expect(seen).toEqual(newestFirst);
    },
  );
});
