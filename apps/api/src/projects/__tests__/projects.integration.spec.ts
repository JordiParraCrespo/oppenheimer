import { randomUUID } from 'node:crypto';
import { newId, OutboxMessageSchema, OutboxService } from '@oppenheimer/backend-ddd';
import {
  type OrganizationId,
  type ProjectId,
  SYSTEM_ROLE_PERMISSIONS,
  type UserId,
} from '@oppenheimer/shared';
import { DataSource } from 'typeorm';
import { useTestDatabase } from '../../__tests__/integration-services';
import { ProjectMapper } from '../database/project.mapper';
import { ProjectOrmEntity } from '../database/project.orm-entity';
import { ProjectRepository } from '../database/project.repository';
import { ProjectRepositoryOrmEntity } from '../database/project-repository.orm-entity';
import { ProjectEntity } from '../domain/project.entity';

/**
 * Projects against a real Postgres: the slug constraint, the repository set and its
 * composite keys, the scoped writes and the archive. This proves Postgres behaves the
 * way the unit tests' doubles claim. The schema is built by running the migrations,
 * not `synchronize`, so a mistake in a migration fails here rather than in production.
 */
describe('projects: the saved scope (integration)', () => {
  let dataSource: DataSource;
  let repository: ProjectRepository;
  let outbox: OutboxService;
  /** The drains the outbox has asked for, so a test can wait for the one it caused. */
  let drains: Promise<void>[];
  let organizationId: OrganizationId;
  let installationId: string;

  const held = (githubRepoId: string, isDefault = true) => ({
    installationId,
    githubRepoId,
    repositoryFullName: `acme/repo-${githubRepoId}`,
    baseBranch: 'main',
    isDefault,
  });

  const scope = () => ({
    userId: newId<UserId>(),
    organizationId,
    teamIds: [] as string[],
    grants: new Map<string, Set<string>>(),
    bypass: false,
  });

  beforeAll(async () => {
    const db = await useTestDatabase();

    dataSource = new DataSource({
      type: 'postgres',
      url: db.url,
      // No Nest container here on purpose: what is proved lives in the repository,
      // and booting the application would only add Redis and Better Auth to the
      // set of things that can make this suite red.
      entities: [ProjectOrmEntity, ProjectRepositoryOrmEntity, OutboxMessageSchema],
      synchronize: false,
    });
    await dataSource.initialize();

    // A real outbox, so the archive's event lands as a row; the drainer stands
    // in for the relay and marks what it claims processed.
    outbox = new OutboxService(dataSource);
    outbox.registerDrainer(() => {
      const drain = (async () => {
        const claimed = await outbox.claim('projects-integration');
        await outbox.markProcessed(claimed.map((row) => row.id));
      })();
      drains.push(drain);
      return drain;
    });
    repository = new ProjectRepository(
      dataSource.getRepository(ProjectOrmEntity),
      new ProjectMapper(),
      outbox,
    );
  }, 180000);

  afterAll(async () => {
    await dataSource?.destroy();
  });

  beforeEach(async () => {
    drains = [];
    // A workspace per test: `project.organizationId` has a foreign key, and the
    // slug is unique per workspace.
    organizationId = newId();
    await dataSource.query(
      `INSERT INTO "organization" ("id", "name", "slug") VALUES ($1, $2, $3)`,
      [organizationId, 'Acme', `acme-${organizationId.slice(0, 8)}`],
    );
    installationId = await insertInstallation(organizationId);
  });

  /** Counted, not random: GitHub's installation ids are unique among live rows. */
  let lastGithubInstallationId = 0;

  async function insertInstallation(org: string): Promise<string> {
    const id = randomUUID();
    const [user] = await dataSource.query(
      `INSERT INTO "user" ("id", "name", "email", "firstName", "lastName")
       VALUES ($1, 'Ana', $2, 'Ana', 'Díaz') RETURNING "id"`,
      [randomUUID(), `${randomUUID()}@example.com`],
    );
    await dataSource.query(
      `INSERT INTO "github_installation"
         ("id", "organizationId", "githubInstallationId", "accountLogin", "accountType",
          "repositorySelection", "installedByUserId")
       VALUES ($1, $2, $3, 'acme', 'Organization', 'all', $4)`,
      [id, org, ++lastGithubInstallationId, user.id],
    );
    return id;
  }

  const newProject = (slug: string, repositories = [held('11')]) =>
    ProjectEntity.createNew({ organizationId, name: slug, slug, repositories });

  it('scopes every read and every save to the workspace', async () => {
    const caller = scope();
    const project = newProject('xrp-mobile');
    await repository.insert(project);

    const other = { ...caller, organizationId: newId<OrganizationId>() };
    expect((await repository.findPage(other, {}, 50)).items).toEqual([]);
    expect((await repository.findOneById(other, project.id)).isNone()).toBe(true);

    project.rename('XRP Mobile', new Date());
    expect((await repository.saveSettingsIfActive(other, project)).isNone()).toBe(true);
    expect((await repository.saveSettingsIfActive(caller, project)).unwrap().name).toBe(
      'XRP Mobile',
    );
  });

  it('never lets a save revive a project that was retired meanwhile', async () => {
    const caller = scope();
    const project = newProject('xrp-mobile');
    await repository.insert(project);

    // The save below loaded before the archive landed, which is exactly the stale
    // snapshot a whole-aggregate write would put back over it.
    await dataSource.query(`UPDATE "project" SET "archivedAt" = now() WHERE "id" = $1`, [
      project.id,
    ]);
    project.rename('XRP Mobile', new Date());

    expect((await repository.saveSettingsIfActive(caller, project)).isNone()).toBe(true);
    const [row] = await dataSource.query(
      `SELECT "name", "archivedAt" FROM "project" WHERE "id" = $1`,
      [project.id],
    );
    expect(row.archivedAt).not.toBeNull();
    expect(row.name).toBe('xrp-mobile');
    expect((await repository.findPage(caller, {}, 50)).items).toEqual([]);
  });

  describe('the list, a page at a time', () => {
    /** Projects made one after another, so `createdAt` orders them as named. */
    async function make(names: string[], repositories = (_name: string) => [held('11')]) {
      const made: ProjectEntity[] = [];
      for (const name of names) {
        const project = ProjectEntity.createNew({
          organizationId,
          name,
          slug: `p-${randomUUID().slice(0, 8)}`,
          repositories: repositories(name),
        });
        await repository.insert(project);
        made.push(project);
      }
      return made;
    }

    it('walks newest first by cursor, counting every match once', async () => {
      const caller = scope();
      const made = await make(['one', 'two', 'three', 'four', 'five']);

      const first = await repository.findPage(caller, {}, 2);
      expect(first.total).toBe(5);
      expect(first.items.map((project) => project.name)).toEqual(['five', 'four']);
      expect(first.next).not.toBeNull();

      // A project made between two pages lands before the cursor and is not read twice.
      await make(['six']);
      const second = await repository.findPage(caller, {}, 2, first.next ?? undefined);
      expect(second.items.map((project) => project.name)).toEqual(['three', 'two']);
      const third = await repository.findPage(caller, {}, 2, second.next ?? undefined);
      expect(third.items.map((project) => project.id)).toEqual([made[0]?.id]);
      expect(third.next).toBeNull();
    });

    it('searches the name and the repositories literally, wildcards and all', async () => {
      const caller = scope();
      await make(['100% done', '100 percent', 'a_b', 'axb', 'café ☕', 'plain'], (name) =>
        name === 'plain'
          ? [{ ...held('21'), repositoryFullName: 'acme/needle-repo' }]
          : [held('22')],
      );
      const names = async (q: string) =>
        (await repository.findPage(caller, { q }, 50)).items.map((project) => project.name);

      expect(await names('%')).toEqual(['100% done']);
      expect(await names('a_b')).toEqual(['a_b']);
      expect(await names('☕')).toEqual(['café ☕']);
      expect(await names('CAFÉ')).toEqual(['café ☕']);
      expect(await names('needle')).toEqual(['plain']);
      expect((await repository.findPage(caller, { q: '%' }, 50)).total).toBe(1);
    });

    it('reads the projects of a name as a person reads it, whatever their case and spaces', async () => {
      const caller = scope();
      await make(['Local  SEO', 'local seo', 'Local SEO audit', 'Café ☕']);
      const named = async (names: string[]) =>
        (await repository.findPage(caller, { names }, 50)).items.map((project) => project.name);

      expect((await named([' LOCAL seo '])).sort()).toEqual(['Local  SEO', 'local seo']);
      expect(await named(['café ☕'])).toEqual(['Café ☕']);
      expect(await named(['local'])).toEqual([]);
      expect(await named([])).toEqual([]);
    });

    it('keeps Unassigned in a search only when the reader’s label for it matched', async () => {
      const caller = scope();
      await repository.provisionUnassigned(organizationId);
      await make(['Website']);

      const plain = await repository.findPage(caller, { q: 'zzz' }, 50);
      expect(plain.items).toEqual([]);
      const labelled = await repository.findPage(caller, { q: 'zzz', unassigned: true }, 50);
      expect(labelled.items.map((project) => project.isUnassigned)).toEqual([true]);
      const only = await repository.findPage(caller, { unassignedOnly: true }, 50);
      expect(only.items.map((project) => project.isUnassigned)).toEqual([true]);
    });

    it('reads the ids asked for, archived ones only when asked, and none for an empty list', async () => {
      const caller = scope();
      const [kept, retired] = await make(['kept', 'retired', 'other']);
      await dataSource.query(`UPDATE "project" SET "archivedAt" = now() WHERE "id" = $1`, [
        retired?.id,
      ]);
      const ids = [kept?.id ?? '', retired?.id ?? ''];

      const active = await repository.findPage(caller, { ids }, 50);
      expect(active.items.map((project) => project.name)).toEqual(['kept']);
      const every = await repository.findPage(caller, { ids, includeArchived: true }, 50);
      expect(every.items.map((project) => project.name)).toEqual(['retired', 'kept']);
      expect((await repository.findPage(caller, { ids: [] }, 50)).items).toEqual([]);
    });

    it('reads the slugs asked for, `unassigned` naming the Unassigned project whatever its slug', async () => {
      const caller = scope();
      await repository.insert(
        ProjectEntity.createNew({
          organizationId,
          name: 'Unassigned work',
          slug: 'unassigned',
          repositories: [held('81')],
        }),
      );
      await repository.provisionUnassigned(organizationId);
      const [web] = await make(['web', 'other']);
      const slugs = [web?.slug ?? '', 'unassigned', 'gone'];

      const page = await repository.findPage(caller, { slugs }, 50);
      const read = (project: ProjectEntity) =>
        project.isUnassigned ? 'the Unassigned project' : project.slug;
      expect(page.items.map(read).sort()).toEqual(
        ['the Unassigned project', 'unassigned', web?.slug].sort(),
      );
      expect(page.total).toBe(3);
      expect((await repository.findPage(caller, { slugs: ['gone'] }, 50)).items).toEqual([]);
    });
  });

  it('creates a named project with its repositories, in order, and its defaults', async () => {
    const project = ProjectEntity.createNew({
      organizationId,
      name: 'Client sites',
      slug: 'client-sites',
      repositories: [held('31'), held('32', false)],
      defaultAgent: 'codex',
    });

    expect(await repository.insert(project)).toBe('inserted');

    const stored = (await repository.findOneById(scope(), project.id)).unwrap();
    expect(stored.repositories.map((held) => held.githubRepoId)).toEqual(['31', '32']);
    expect(stored.repositories.map((held) => held.isDefault)).toEqual([true, false]);
    expect(stored.defaultAgent).toBe('codex');
    expect(stored.isUnassigned).toBe(false);
  });

  it('reports a taken directory name, and leaves no repository rows behind', async () => {
    const first = ProjectEntity.createNew({
      organizationId,
      name: 'Client sites',
      slug: 'client-sites',
      repositories: [held('41')],
    });
    const second = ProjectEntity.createNew({
      organizationId,
      name: 'Client Sites',
      slug: 'client-sites',
      repositories: [held('42')],
    });

    expect(await repository.insert(first)).toBe('inserted');
    expect(await repository.insert(second)).toBe('slug-taken');
    const [{ count }] = await dataSource.query(
      `SELECT count(*)::int FROM "project_repository" WHERE "projectId" = $1`,
      [second.id],
    );
    expect(count).toBe(0);
  });

  it('lets two projects hold the same repository', async () => {
    for (const slug of ['one', 'two']) {
      const project = ProjectEntity.createNew({
        organizationId,
        name: slug,
        slug,
        repositories: [held('51')],
      });
      expect(await repository.insert(project)).toBe('inserted');
    }

    const [{ count }] = await dataSource.query(
      `SELECT count(*)::int FROM "project_repository"
        WHERE "organizationId" = $1 AND "githubRepoId" = '51'`,
      [organizationId],
    );
    expect(count).toBe(2);
  });

  it('replaces the repository set on save, and keeps it on an archived project', async () => {
    const caller = scope();
    const project = ProjectEntity.createNew({
      organizationId,
      name: 'Atlas',
      slug: 'atlas',
      repositories: [held('61'), held('62', false)],
    });
    await repository.insert(project);

    const at = new Date('2026-12-01T10:00:00.123Z');
    project.configure(
      { repositories: [held('63')], defaultHostId: null, defaultAgent: 'codex' },
      at,
    );
    const saved = (await repository.saveSettingsIfActive(caller, project)).unwrap();

    expect(saved.repositories.map((held) => held.githubRepoId)).toEqual(['63']);
    expect(saved.defaultAgent).toBe('codex');
    expect(saved.updatedAt).toEqual(at);

    const archived = await repository.archiveIfUnused(
      caller,
      project.id,
      new Date(),
      async () => false,
    );
    expect(archived.result).toBe('archived');
    if (archived.result !== 'not-found') {
      expect(archived.project.repositories.map((held) => held.githubRepoId)).toEqual(['63']);
    }
  });

  /** Two copies of one stored project, as two requests read it at once. */
  async function readTwice(project: ProjectEntity): Promise<[ProjectEntity, ProjectEntity]> {
    await repository.insert(project);
    const read = async () => (await repository.findOneById(scope(), project.id)).unwrap();
    return [await read(), await read()];
  }

  it('keeps both of two edits made at once: a rename survives a new default agent', async () => {
    const [renamed, reassigned] = await readTwice(newProject('polaris'));
    renamed.configure({ name: 'Polaris 2' }, new Date());
    // The console sends every field of its form: the name as read is no change.
    reassigned.configure({ name: reassigned.name, defaultAgent: 'codex' }, new Date());

    await repository.saveSettingsIfActive(scope(), renamed);
    const saved = (await repository.saveSettingsIfActive(scope(), reassigned)).unwrap();

    const stored = (await repository.findOneById(scope(), renamed.id)).unwrap();
    for (const project of [saved, stored]) {
      expect([project.name, project.defaultAgent]).toEqual(['Polaris 2', 'codex']);
    }
  });

  it('keeps the repositories an edit replaced when another edit left them alone', async () => {
    const [refilled, renamed] = await readTwice(newProject('vela'));
    refilled.configure({ repositories: [held('71'), held('72', false)] }, new Date());
    renamed.configure({ name: 'Vela 2' }, new Date());

    await repository.saveSettingsIfActive(scope(), refilled);
    const saved = (await repository.saveSettingsIfActive(scope(), renamed)).unwrap();

    const stored = (await repository.findOneById(scope(), renamed.id)).unwrap();
    for (const project of [saved, stored]) {
      expect(project.name).toBe('Vela 2');
      expect(project.repositories.map((held) => held.githubRepoId)).toEqual(['71', '72']);
    }
  });

  /** Every write the console should hear of, so the sidebar shows what a bot made from chat. */
  async function eventsOf(projectId: ProjectId): Promise<string[]> {
    await Promise.all(drains);
    const rows: { eventName: string }[] = await dataSource.query(
      `SELECT "eventName" FROM "outbox_message" WHERE "aggregateId" = $1 ORDER BY "createdAt"`,
      [projectId],
    );
    return rows.map((row) => row.eventName);
  }

  it('stages the creation’s change with the row, and the console hears of it', async () => {
    const project = newProject('vega');

    await repository.insert(project);

    expect(await eventsOf(project.id)).toEqual(['ProjectChangedDomainEvent']);
    expect(project.domainEvents).toHaveLength(0);
  });

  it('stages a settings change only when the write landed', async () => {
    const project = newProject('rigel');
    await repository.insert(project);
    project.configure({ name: 'Rigel 2' }, new Date());
    await repository.saveSettingsIfActive(scope(), project);
    expect(await eventsOf(project.id)).toEqual([
      'ProjectChangedDomainEvent',
      'ProjectChangedDomainEvent',
    ]);

    await repository.archiveIfUnused(scope(), project.id, new Date(), async () => false);
    project.configure({ name: 'Rigel 3' }, new Date());
    const refused = await repository.saveSettingsIfActive(scope(), project);

    expect(refused.isNone()).toBe(true);
    expect(await eventsOf(project.id)).toEqual([
      'ProjectChangedDomainEvent',
      'ProjectChangedDomainEvent',
      'ProjectArchivedDomainEvent',
    ]);
  });

  it('stages the archive’s event once, and wakes the relay after the commit', async () => {
    const project = newProject('orion');
    await repository.insert(project);
    await Promise.all(drains);
    drains = [];

    const now = new Date('2026-12-01T10:00:00.123Z');
    const archived = await repository.archiveIfUnused(scope(), project.id, now, async () => false);

    expect(archived).toMatchObject({
      result: 'archived',
      project: { archivedAt: now, updatedAt: now },
    });
    // The wake came from the commit, not from the relay's poll: one drain was
    // asked for, and once it ran the one row the archive owed is delivered.
    expect(drains).toHaveLength(1);
    await Promise.all(drains);
    const rows: { eventName: string; status: string }[] = await dataSource.query(
      `SELECT "eventName", "status" FROM "outbox_message" WHERE "aggregateId" = $1 ORDER BY "createdAt"`,
      [project.id],
    );
    expect(rows).toEqual([
      { eventName: 'ProjectChangedDomainEvent', status: 'processed' },
      { eventName: 'ProjectArchivedDomainEvent', status: 'processed' },
    ]);
  });

  it('restores an archived project through the caller’s scope, staging the change once', async () => {
    const project = newProject('deneb');
    await repository.insert(project);
    await repository.archiveIfUnused(scope(), project.id, new Date(), async () => false);

    const at = new Date('2026-12-01T10:00:00.123Z');
    const restored = await repository.restoreIfArchived(scope(), project.id, at);
    const again = await repository.restoreIfArchived(scope(), project.id, new Date());

    expect(restored.result).toBe('restored');
    if (restored.result !== 'not-found') {
      expect(restored.project.isArchived).toBe(false);
      expect(restored.project.slug).toBe('deneb');
      expect(restored.project.updatedAt).toEqual(at);
    }
    expect(again.result).toBe('active');
    expect(await eventsOf(project.id)).toEqual([
      'ProjectChangedDomainEvent',
      'ProjectArchivedDomainEvent',
      'ProjectChangedDomainEvent',
    ]);
    // The restored project takes work again: its settings can be changed.
    project.configure({ name: 'Deneb 2' }, new Date());
    expect((await repository.saveSettingsIfActive(scope(), project)).isSome()).toBe(true);
  });

  it('answers not-found for a project of another workspace, writing nothing', async () => {
    const project = newProject('altair');
    await repository.insert(project);
    await repository.archiveIfUnused(scope(), project.id, new Date(), async () => false);
    const outsider = { ...scope(), organizationId: newId<OrganizationId>() };

    const outcome = await repository.restoreIfArchived(outsider, project.id, new Date());

    expect(outcome.result).toBe('not-found');
    expect(await eventsOf(project.id)).toEqual([
      'ProjectChangedDomainEvent',
      'ProjectArchivedDomainEvent',
    ]);
  });

  it('wakes nothing when the archive is refused', async () => {
    const project = newProject('lyra');
    await repository.insert(project);
    await Promise.all(drains);
    drains = [];

    const refused = await repository.archiveIfUnused(
      scope(),
      project.id,
      new Date(),
      async () => true,
    );

    expect(refused.result).toBe('in-use');
    expect(drains).toHaveLength(0);
    expect(await eventsOf(project.id)).toEqual(['ProjectChangedDomainEvent']);
  });

  it('refuses a project holding another workspace’s installation, by constraint', async () => {
    const otherOrganization = randomUUID();
    await dataSource.query(
      `INSERT INTO "organization" ("id", "name", "slug") VALUES ($1, $2, $3)`,
      [otherOrganization, 'Other', `other-${otherOrganization.slice(0, 8)}`],
    );
    const foreign = await insertInstallation(otherOrganization);
    const project = ProjectEntity.createNew({
      organizationId,
      name: 'Stolen',
      slug: 'stolen',
      repositories: [{ ...held('71'), installationId: foreign }],
    });

    await expect(repository.insert(project)).rejects.toThrow(
      /FK_project_repository_installation|foreign key/i,
    );
    // The transaction rolled the project back with its repositories.
    expect((await repository.findOneById(scope(), project.id)).isNone()).toBe(true);
  });

  it('grants a workspace owner its projects', async () => {
    // Without this rule every project route answers 403 for the person who owns
    // the workspace: the ability comes from the database role, seeded from
    // the catalog.
    const rule = SYSTEM_ROLE_PERMISSIONS.owner.find((candidate) => candidate.subject === 'Project');
    expect(rule).toBeDefined();
    const ownerRules = async () => {
      const [role] = await dataSource.query(
        `SELECT "permissions" FROM "role" WHERE "name" = 'owner' AND "organizationId" IS NULL`,
      );
      return role.permissions as Record<string, unknown>[];
    };
    expect(await ownerRules()).toContainEqual(rule);
  });

  describe('the Unassigned project', () => {
    it('is provisioned once per workspace, however often it is asked for', async () => {
      await Promise.all([
        repository.provisionUnassigned(organizationId),
        repository.provisionUnassigned(organizationId),
      ]);
      await repository.provisionUnassigned(organizationId);

      const rows = await dataSource.query(
        `SELECT "name", "slug" FROM "project" WHERE "organizationId" = $1 AND "isUnassigned"`,
        [organizationId],
      );
      expect(rows).toEqual([{ name: 'Unassigned', slug: 'unassigned' }]);

      const found = (await repository.findUnassigned(scope())).unwrap();
      expect(found.isUnassigned).toBe(true);
      expect(found.repositories).toEqual([]);
    });

    // What breaks this: an open screen that never hears of the project, or one told
    // again on every ask.
    it('tells the console once, when the row is written', async () => {
      await repository.provisionUnassigned(organizationId);
      await repository.provisionUnassigned(organizationId);

      const { id } = (await repository.findUnassigned(scope())).unwrap();
      expect(await eventsOf(id)).toEqual(['ProjectChangedDomainEvent']);
    });

    // Regression: the event of an organization deleted since was delivered over and
    // over, each time refused by the foreign key.
    it('gives none to a workspace deleted since', async () => {
      const gone = newId<OrganizationId>();
      await repository.provisionUnassigned(gone);
      expect(
        await dataSource.query(`SELECT 1 FROM "project" WHERE "organizationId" = $1`, [gone]),
      ).toEqual([]);
    });

    it('takes another slug when a project already holds `unassigned`', async () => {
      await repository.insert(
        ProjectEntity.createNew({
          organizationId,
          name: 'Unassigned work',
          slug: 'unassigned',
          repositories: [held('81')],
        }),
      );

      await repository.provisionUnassigned(organizationId);

      const found = (await repository.findUnassigned(scope())).unwrap();
      expect(found.slug).toMatch(/^unassigned-[0-9a-f]{8}$/);
    });

    it('cannot be archived', async () => {
      await repository.provisionUnassigned(organizationId);
      const unassigned = (await repository.findUnassigned(scope())).unwrap();

      const outcome = await repository.archiveIfUnused(
        scope(),
        unassigned.id,
        new Date(),
        async () => false,
      );

      expect(outcome.result).toBe('unassigned');
      const [row] = await dataSource.query(`SELECT "archivedAt" FROM "project" WHERE "id" = $1`, [
        unassigned.id,
      ]);
      expect(row.archivedAt).toBeNull();
    });
  });
});
