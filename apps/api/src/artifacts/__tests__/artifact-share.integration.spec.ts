import { randomUUID } from 'node:crypto';
import { newId, OutboxMessageSchema, OutboxService } from '@oppenheimer/backend-ddd';
import type { BotId, OrganizationId } from '@oppenheimer/shared';
import { DataSource } from 'typeorm';
import { useTestDatabase } from '../../__tests__/integration-services';
import { ArtifactMapper } from '../database/artifact.mapper';
import { ArtifactOrmEntity } from '../database/artifact.orm-entity';
import { ArtifactRepository } from '../database/artifact.repository';
import { ArtifactEntity } from '../domain/artifact.entity';

/**
 * Sharing an artifact against a real Postgres, through the repository the
 * share uses: one approval opens one link. The approvals queue runs a job
 * again when it died after the share and before its result was saved; if the
 * person stopped the link in between, the write itself refuses to reopen it,
 * even from a copy of the page read before the stop. What the handler decides
 * is `share-artifact.command-handler.spec.ts`.
 */
describe('Artifact share (integration)', () => {
  let dataSource: DataSource;
  let artifacts: ArtifactRepository;
  let organizationId: OrganizationId;

  beforeAll(async () => {
    const db = await useTestDatabase();
    dataSource = new DataSource({
      type: 'postgres',
      url: db.url,
      entities: [ArtifactOrmEntity, OutboxMessageSchema],
    });
    await dataSource.initialize();
    artifacts = new ArtifactRepository(
      dataSource.getRepository(ArtifactOrmEntity),
      new ArtifactMapper(),
      new OutboxService(dataSource),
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

  async function published(): Promise<ArtifactEntity> {
    const botId = newId<BotId>();
    await dataSource.query(
      `INSERT INTO bot ("id", "organizationId", "name") VALUES ($1, $2, 'Ledger')`,
      [botId, organizationId],
    );
    const page = ArtifactEntity.publish(organizationId, botId, {
      title: 'Signups',
      format: 'markdown',
      content: '# Signups',
    });
    expect(await artifacts.insertWithin(page, 200)).toBe(true);
    return (await artifacts.findOne(organizationId, page.id)).unwrap();
  }

  async function read(id: string): Promise<ArtifactEntity> {
    return (await artifacts.findOne(organizationId, id)).unwrap();
  }

  it('keeps the approval that opened the link after the link is stopped', async () => {
    const page = await published();
    page.share('6f0c2b1e-8d4a-4f7e-9c1a-2b3d4e5f6a7b', new Date());
    expect(await artifacts.saveShare(page, '6f0c2b1e-8d4a-4f7e-9c1a-2b3d4e5f6a7b')).toBe(true);

    const shared = await read(page.id);
    shared.unshare();
    expect(await artifacts.saveUnshare(shared)).toBe(true);

    const stopped = await read(page.id);
    expect(stopped.shareSlug).toBeNull();
    expect(stopped.shareApprovalIds).toEqual(['6f0c2b1e-8d4a-4f7e-9c1a-2b3d4e5f6a7b']);
  });

  it('refuses the same approval a second link, from a copy read before the stop', async () => {
    const approvalId = randomUUID();
    const page = await published();
    // The retried job read the page while the first run's link was still open.
    const firstRun = await read(page.id);
    firstRun.share(approvalId, new Date());
    expect(await artifacts.saveShare(firstRun, approvalId)).toBe(true);
    const shared = await read(page.id);
    shared.unshare();
    expect(await artifacts.saveUnshare(shared)).toBe(true);
    // A copy that saw neither the share nor the stop, as a job racing them would.
    const retry = page;
    retry.share(approvalId, new Date());

    expect(await artifacts.saveShare(retry, approvalId)).toBe(false);
    expect((await read(page.id)).shareSlug).toBeNull();
  });

  it('lets another approval, or the person, share the page again', async () => {
    const first = randomUUID();
    const page = await published();
    page.share(first, new Date());
    expect(await artifacts.saveShare(page, first)).toBe(true);
    const shared = await read(page.id);
    shared.unshare();
    expect(await artifacts.saveUnshare(shared)).toBe(true);

    const second = randomUUID();
    const again = await read(page.id);
    again.share(second, new Date());
    expect(await artifacts.saveShare(again, second)).toBe(true);
    const reshared = await read(page.id);
    expect(reshared.shareApprovalIds).toEqual([first, second]);
    reshared.unshare();
    expect(await artifacts.saveUnshare(reshared)).toBe(true);

    const byThePerson = await read(page.id);
    byThePerson.share(null, new Date());
    expect(await artifacts.saveShare(byThePerson, null)).toBe(true);
    expect((await read(page.id)).shareSlug).not.toBeNull();
  });

  it('refuses an earlier approval a second link after a later one shared and stopped', async () => {
    const first = randomUUID();
    const page = await published();
    const stale = await read(page.id);
    page.share(first, new Date());
    expect(await artifacts.saveShare(page, first)).toBe(true);
    const shared = await read(page.id);
    shared.unshare();
    expect(await artifacts.saveUnshare(shared)).toBe(true);
    const second = randomUUID();
    const again = await read(page.id);
    again.share(second, new Date());
    expect(await artifacts.saveShare(again, second)).toBe(true);
    const reshared = await read(page.id);
    reshared.unshare();
    expect(await artifacts.saveUnshare(reshared)).toBe(true);

    // The first approval's job runs again, from a fresh read and from a stale one.
    const fresh = await read(page.id);
    expect(fresh.spentBy(first)).toBe(true);
    stale.share(first, new Date());
    expect(await artifacts.saveShare(stale, first)).toBe(false);
    expect((await read(page.id)).shareSlug).toBeNull();
  });

  it('keeps spent an approval that only got back the link already open', async () => {
    const approvalId = randomUUID();
    const page = await published();
    page.share(null, new Date());
    expect(await artifacts.saveShare(page, null)).toBe(true);
    const open = await read(page.id);
    expect(await artifacts.saveShareApproval(open, approvalId)).toBe(true);
    expect(await artifacts.saveShareApproval(open, approvalId)).toBe(true);
    expect((await read(page.id)).shareApprovalIds).toEqual([approvalId]);

    const shared = await read(page.id);
    shared.unshare();
    expect(await artifacts.saveUnshare(shared)).toBe(true);
    expect((await read(page.id)).spentBy(approvalId)).toBe(true);
    // Recording against a link that is no longer open answers that it is gone.
    expect(await artifacts.saveShareApproval(open, randomUUID())).toBe(false);
  });
});
