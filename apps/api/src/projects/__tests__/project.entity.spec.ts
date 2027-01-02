import type { OrganizationId } from '@oppenheimer/shared';
import en from '@oppenheimer/translations/en/index.json';
import es from '@oppenheimer/translations/es/index.json';
import { describe, expect, it } from 'vitest';
import { testId } from '../../__tests__/ids.spec-support';
import { ProjectEntity, UNASSIGNED_PROJECT_LABELS } from '../domain/project.entity';

const NOW = new Date('2026-12-01T10:00:00Z');

const REPOSITORIES = [
  {
    installationId: 'installation-1',
    githubRepoId: '42',
    repositoryFullName: 'acme/xrp-mobile',
    baseBranch: 'main',
    isDefault: true,
  },
];

const VALID = {
  organizationId: testId<OrganizationId>('org-1'),
  name: 'xrp-mobile',
  slug: 'xrp-mobile',
  repositories: REPOSITORIES,
};

describe('ProjectEntity', () => {
  it('raises its archive once: what starts work in it is told to stop', () => {
    const project = ProjectEntity.createNew(VALID);
    project.clearEvents();
    const first = new Date('2026-09-28T10:00:00Z');
    project.archive(first);
    project.archive(new Date('2026-09-29T10:00:00Z'));
    expect(project.archivedAt).toEqual(first);
    expect(project.updatedAt).toEqual(first);
    expect(project.domainEvents.map((event) => event.constructor.name)).toEqual([
      'ProjectArchivedDomainEvent',
    ]);
  });

  it('announces its creation and each settings change, so the console re-reads its projects', () => {
    const project = ProjectEntity.createNew(VALID);
    expect(project.domainEvents.map((event) => event.constructor.name)).toEqual([
      'ProjectChangedDomainEvent',
    ]);
    project.clearEvents();

    project.configure({ defaultAgent: 'codex' }, NOW);

    expect(project.domainEvents.map((event) => event.constructor.name)).toEqual([
      'ProjectChangedDomainEvent',
    ]);
  });

  it('announces nothing when a configure changes nothing', () => {
    const project = ProjectEntity.createNew(VALID);
    project.clearEvents();

    project.configure({ name: project.name, repositories: project.repositories }, NOW);

    expect(project.domainEvents).toHaveLength(0);
  });

  it('restores an archived project with its slug, announcing it once', () => {
    const project = ProjectEntity.createNew(VALID);
    project.archive(new Date('2026-09-28T10:00:00Z'));
    project.clearEvents();

    project.restore(NOW);
    project.restore(NOW);

    expect(project.isArchived).toBe(false);
    expect(project.updatedAt).toEqual(NOW);
    expect(project.slug).toBe(VALID.slug);
    expect(project.domainEvents.map((event) => event.constructor.name)).toEqual([
      'ProjectChangedDomainEvent',
    ]);
  });

  it('keeps the slug when the project is renamed', () => {
    const project = ProjectEntity.createNew(VALID);

    project.rename('XRP Mobile (v2)', NOW);

    expect(project.name).toBe('XRP Mobile (v2)');
    expect(project.updatedAt).toEqual(NOW);
    expect(project.slug).toBe('xrp-mobile');
  });

  it('refuses a project with no organization or no name', () => {
    expect(() => ProjectEntity.createNew({ ...VALID, organizationId: testId(' ') })).toThrow(
      expect.objectContaining({ code: 'GENERIC.ARGUMENT_NOT_PROVIDED' }),
    );
    expect(() => ProjectEntity.createNew({ ...VALID, name: '  ' })).toThrow(
      expect.objectContaining({ code: 'GENERIC.ARGUMENT_NOT_PROVIDED' }),
    );
    expect(() => ProjectEntity.createNew(VALID).rename('', NOW)).toThrow(
      expect.objectContaining({ code: 'GENERIC.ARGUMENT_NOT_PROVIDED' }),
    );
  });

  it('refuses a slug that is not lower-case kebab', () => {
    for (const slug of ['XRP Mobile', 'xrp_mobile', 'xrp--mobile', '-xrp', 'xrp-', '']) {
      expect(() => ProjectEntity.createNew({ ...VALID, slug })).toThrow(
        expect.objectContaining({ code: 'GENERIC.ARGUMENT_INVALID' }),
      );
    }
    expect(ProjectEntity.createNew({ ...VALID, slug: 'client-sites-3f9a7b2c' }).slug).toBe(
      'client-sites-3f9a7b2c',
    );
  });
});

describe('a project’s repositories and defaults', () => {
  const repo = (githubRepoId: string, isDefault = false) => ({
    installationId: 'installation-1',
    githubRepoId,
    repositoryFullName: `acme/repo-${githubRepoId}`,
    baseBranch: 'main',
    isDefault,
  });

  it('starts un-archived, with no defaults, and is not the Unassigned project', () => {
    const project = ProjectEntity.createNew(VALID);

    expect(project.archivedAt).toBeNull();
    expect(project.isArchived).toBe(false);
    expect(project.defaultHostId).toBeNull();
    expect(project.defaultAgent).toBeNull();
    expect(project.isUnassigned).toBe(false);
    expect(project.createdByUserId).toBeNull();
  });

  it('is created holding no repository', () => {
    expect(ProjectEntity.createNew({ ...VALID, repositories: [] }).repositories).toEqual([]);
  });

  it('refuses repositories with none offered by default', () => {
    expect(() => ProjectEntity.createNew({ ...VALID, repositories: [repo('1')] })).toThrow(
      expect.objectContaining({ code: 'GENERIC.ARGUMENT_INVALID' }),
    );
  });

  it('refuses one repository twice and a blank base', () => {
    expect(() =>
      ProjectEntity.createNew({ ...VALID, repositories: [repo('1', true), repo('1')] }),
    ).toThrow(expect.objectContaining({ code: 'GENERIC.ARGUMENT_INVALID' }));
    expect(() =>
      ProjectEntity.createNew({
        ...VALID,
        repositories: [{ ...repo('1', true), baseBranch: '  ' }],
      }),
    ).toThrow(expect.objectContaining({ code: 'GENERIC.ARGUMENT_INVALID' }));
  });

  it('replaces the repositories as a set, and leaves the rest alone', () => {
    const project = ProjectEntity.createNew({ ...VALID, defaultAgent: 'codex' });

    project.configure({ repositories: [repo('7'), repo('8', true)] }, NOW);

    expect(project.repositories.map((repository) => repository.githubRepoId)).toEqual(['7', '8']);
    expect(project.defaultAgent).toBe('codex');
    expect(project.slug).toBe('xrp-mobile');
  });

  it('refuses a set that would leave no default, and keeps the old one', () => {
    const project = ProjectEntity.createNew(VALID);

    expect(() => project.configure({ repositories: [repo('7')] }, NOW)).toThrow(
      expect.objectContaining({ code: 'GENERIC.ARGUMENT_INVALID' }),
    );
    expect(project.repositories).toEqual(REPOSITORIES);
  });

  it('clears a default given null, and leaves it given nothing', () => {
    const project = ProjectEntity.createNew({
      ...VALID,
      defaultHostId: testId('host-1'),
      defaultAgent: 'codex',
    });

    project.configure({ defaultHostId: null }, NOW);

    expect(project.defaultHostId).toBeNull();
    expect(project.defaultAgent).toBe('codex');
  });

  it('refuses the Unassigned project’s name, in any case, to any other project', () => {
    for (const name of ['Unassigned', 'unassigned ', ' UNASSIGNED', 'Sin asignar', 'sin ASIGNAR']) {
      expect(() => ProjectEntity.createNew({ ...VALID, name })).toThrow(
        expect.objectContaining({ code: 'GENERIC.ARGUMENT_INVALID' }),
      );
      expect(() => ProjectEntity.createNew(VALID).rename(name, NOW)).toThrow(
        expect.objectContaining({ code: 'GENERIC.ARGUMENT_INVALID' }),
      );
      expect(() => ProjectEntity.createNew(VALID).configure({ name }, NOW)).toThrow(
        expect.objectContaining({ code: 'GENERIC.ARGUMENT_INVALID' }),
      );
    }
  });

  it('reserves the label every locale gives the Unassigned project', () => {
    // A locale added to the console without its label here would let a
    // look-alike back into that locale's sidebar.
    for (const catalog of [en, es]) {
      expect(UNASSIGNED_PROJECT_LABELS).toContain(catalog.projects.unassigned);
    }
  });

  it('still loads a project named so before the rule, and lets it be renamed', () => {
    const project = ProjectEntity.create({
      id: testId('project-lookalike'),
      props: {
        organizationId: testId('org-1'),
        name: 'Unassigned',
        slug: 'unassigned-0986fac9',
        archivedAt: null,
        createdByUserId: null,
        repositories: [],
        defaultHostId: null,
        defaultAgent: null,
        isUnassigned: false,
      },
    });

    expect(() =>
      project.configure({ name: 'Unassigned', defaultAgent: 'codex' }, NOW),
    ).not.toThrow();
    project.rename('Scratch', NOW);
    expect(project.name).toBe('Scratch');
  });

  describe('the Unassigned project', () => {
    const unassigned = () =>
      ProjectEntity.create({
        id: testId('project-unassigned'),
        props: {
          organizationId: testId('org-1'),
          name: 'Unassigned',
          slug: 'unassigned',
          archivedAt: null,
          createdByUserId: null,
          repositories: [],
          defaultHostId: null,
          defaultAgent: null,
          isUnassigned: true,
        },
      });

    it('holds no repository, and takes defaults like any project', () => {
      const project = unassigned();

      project.configure({ defaultAgent: 'codex', repositories: [repo('7', true)] }, NOW);

      expect(project.defaultAgent).toBe('codex');
      expect(project.repositories.map((repository) => repository.githubRepoId)).toEqual(['7']);
    });

    it('keeps its name', () => {
      const project = unassigned();

      expect(() => project.rename('Personal', NOW)).toThrow(
        expect.objectContaining({ code: 'GENERIC.ARGUMENT_INVALID' }),
      );
      expect(() => project.configure({ name: 'Personal' }, NOW)).toThrow(
        expect.objectContaining({ code: 'GENERIC.ARGUMENT_INVALID' }),
      );
      expect(() => project.configure({ name: 'Unassigned' }, NOW)).not.toThrow();
    });

    it('cannot be archived', () => {
      expect(() => unassigned().archive(new Date())).toThrow(
        expect.objectContaining({ code: 'GENERIC.ARGUMENT_INVALID' }),
      );
    });
  });

  it('hands out copies, so the list changes only through configure', () => {
    const project = ProjectEntity.createNew(VALID);

    project.repositories[0].baseBranch = 'hacked';

    expect(project.repositories[0].baseBranch).toBe('main');
  });
});
