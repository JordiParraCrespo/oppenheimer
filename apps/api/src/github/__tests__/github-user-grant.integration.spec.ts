import { newId } from '@oppenheimer/backend-ddd';
import type { UserId } from '@oppenheimer/shared';
import { DataSource } from 'typeorm';
import { testId } from '../../__tests__/ids.spec-support';
import { createTestDatabase } from '../../__tests__/integration-services';
import { GithubUserGrantOrmEntity } from '../database/github-user-grant.orm-entity';
import { GithubUserGrantRepository } from '../database/github-user-grant.repository';
import type { GithubUserGrantRecord } from '../database/github-user-grant.repository.port';

/**
 * A person's GitHub grant against a real Postgres when a refresh, or the drop of
 * a refused one, meets the person connecting again. GitHub's two calls take a
 * while, so both decide on a grant read earlier. What breaks this: writing or
 * deleting by person alone, which lost the grant they had just given.
 */
describe('GitHub user grants (integration)', () => {
  let dataSource: DataSource;
  let grants: GithubUserGrantRepository;

  beforeAll(async () => {
    const db = await createTestDatabase();
    dataSource = new DataSource({
      type: 'postgres',
      url: db.url,
      entities: [GithubUserGrantOrmEntity],
    });
    await dataSource.initialize();
    grants = new GithubUserGrantRepository(dataSource.getRepository(GithubUserGrantOrmEntity));
  }, 180000);

  afterAll(async () => {
    await dataSource?.destroy();
  });

  const EXPIRES = new Date('2026-12-24T18:00:00Z');

  async function person(): Promise<UserId> {
    const id = newId<UserId>();
    await dataSource.query(
      `INSERT INTO "user" ("id", "name", "email", "firstName", "lastName")
       VALUES ($1, 'Ana', $2, 'Ana', 'Díaz')`,
      [id, `${id}@example.com`],
    );
    return id;
  }

  const grant = (userId: UserId, token: string): GithubUserGrantRecord => ({
    userId,
    githubUserId: 583231,
    login: 'ana-dev',
    accessTokenSealed: Buffer.from(`access:${token}`),
    accessExpiresAt: EXPIRES,
    refreshTokenSealed: Buffer.from(`refresh:${token}`),
    refreshExpiresAt: null,
  });

  it('keeps one grant per person, the last one they gave', async () => {
    const ana = await person();
    await grants.upsert(grant(ana, 'first'));
    await grants.upsert({ ...grant(ana, 'second'), login: 'ana-renamed' });

    expect((await grants.findByUserId(ana)).unwrap()).toEqual({
      ...grant(ana, 'second'),
      login: 'ana-renamed',
    });
  });

  it('stores one of two refreshes of the same grant', async () => {
    const ana = await person();
    const read = grant(ana, 'read');
    await grants.upsert(read);

    await expect(grants.replace(read, grant(ana, 'winner'))).resolves.toBe(true);
    await expect(grants.replace(read, grant(ana, 'loser'))).resolves.toBe(false);

    expect((await grants.findByUserId(ana)).unwrap()).toEqual(grant(ana, 'winner'));
  });

  it('leaves a grant given since the read, whether the old one refreshed or was refused', async () => {
    const ana = await person();
    const read = grant(ana, 'read');
    await grants.upsert(read);
    await grants.upsert(grant(ana, 'reconnected'));

    await expect(grants.replace(read, grant(ana, 'refreshed'))).resolves.toBe(false);
    await grants.drop(read);

    expect((await grants.findByUserId(ana)).unwrap()).toEqual(grant(ana, 'reconnected'));
  });

  it('drops the grant it read, and nobody else’s', async () => {
    const [ana, ben] = [await person(), await person()];
    // The same sealed bytes: only the person tells the rows apart.
    await grants.upsert(grant(testId(ana), 'same'));
    await grants.upsert(grant(testId(ben), 'same'));

    await grants.replace(grant(ben, 'same'), grant(ben, 'refreshed'));
    await grants.drop(grant(ana, 'same'));

    expect((await grants.findByUserId(ana)).isNone()).toBe(true);
    expect((await grants.findByUserId(ben)).unwrap()).toEqual(grant(ben, 'refreshed'));
  });
});
