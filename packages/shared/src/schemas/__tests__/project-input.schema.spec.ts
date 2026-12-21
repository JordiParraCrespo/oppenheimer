import { describe, expect, expectTypeOf, it } from 'vitest';
import type { z } from 'zod';
import {
  createProjectSchema,
  MAX_PROJECT_REPOSITORIES,
  updateProjectSchema,
} from '../project.schema.js';

const uuid = '3f0d9e2c-6a4b-4e9a-9c3d-7b1e5a2f8c40';
const repository = (githubRepoId: number, isDefault = false) => ({
  installationId: uuid,
  githubRepoId,
  baseBranch: 'main',
  isDefault,
});

const issuesOf = (input: unknown) => {
  const result = updateProjectSchema.safeParse(input);
  return result.success
    ? []
    : result.error.issues.map((issue) => ({ code: issue.code, path: issue.path }));
};

type AgentId = z.infer<typeof createProjectSchema>['defaultAgent'];
type RepositoryBody = {
  installationId: string;
  githubRepoId: number;
  baseBranch: string;
  isDefault: boolean;
};
type UpdateBody = {
  name?: string | undefined;
  repositories?: RepositoryBody[] | undefined;
  defaultHostId?: string | null | undefined;
  defaultAgent?: AgentId | undefined;
};

/**
 * `PATCH /projects/{id}` takes the `POST` body with every field optional: an
 * absent field is left alone, `null` clears a default, and the repository
 * rules hold on every write. A regression that let `null` through for the
 * name or the list, dropped a repository rule from the patch, kept an unknown
 * key, or moved an error path would let a write the create refuses reach the
 * project.
 */
describe('updateProjectSchema', () => {
  it('lists the create fields in the same order', () => {
    expect(Object.keys(updateProjectSchema.shape)).toEqual(Object.keys(createProjectSchema.shape));
    expect(Object.keys(updateProjectSchema.shape)).toEqual([
      'name',
      'repositories',
      'defaultHostId',
      'defaultAgent',
    ]);
  });

  it('takes an empty patch and leaves absent fields absent', () => {
    expect(updateProjectSchema.parse({})).toEqual({});
    expect(Object.keys(updateProjectSchema.parse({ name: 'A' }))).toEqual(['name']);
    expect(updateProjectSchema.parse({ name: undefined })).toEqual({});
  });

  it('clears a default with null, never the name or the repositories', () => {
    expect(updateProjectSchema.parse({ defaultHostId: null, defaultAgent: null })).toEqual({
      defaultHostId: null,
      defaultAgent: null,
    });
    expect(issuesOf({ name: null })).toEqual([{ code: 'invalid_type', path: ['name'] }]);
    expect(issuesOf({ repositories: null })).toEqual([
      { code: 'invalid_type', path: ['repositories'] },
    ]);
  });

  it('strips keys no body takes, the slug included, at both levels', () => {
    expect(
      updateProjectSchema.parse({
        name: 'A',
        slug: 'a',
        repositories: [{ ...repository(1, true), name: 'owner/repo' }],
      }),
    ).toEqual({ name: 'A', repositories: [repository(1, true)] });
  });

  it('holds the repository rules a create holds', () => {
    expect(updateProjectSchema.parse({ repositories: [] })).toEqual({ repositories: [] });
    expect(issuesOf({ repositories: [repository(1), repository(2)] })).toEqual([
      { code: 'custom', path: ['repositories'] },
    ]);
    expect(issuesOf({ repositories: [repository(1, true), repository(1)] })).toEqual([
      { code: 'custom', path: ['repositories'] },
    ]);
    const many = (length: number) => Array.from({ length }, (_, i) => repository(i + 1, i === 0));
    expect(issuesOf({ repositories: many(MAX_PROJECT_REPOSITORIES) })).toEqual([]);
    expect(issuesOf({ repositories: many(MAX_PROJECT_REPOSITORIES + 1) })).toEqual([
      { code: 'too_big', path: ['repositories'] },
    ]);
  });

  it('reports each failure at its field, in field order', () => {
    expect(
      issuesOf({
        name: '',
        repositories: [{ ...repository(1, true), githubRepoId: -1, baseBranch: '' }],
        defaultHostId: 'not-a-uuid',
        defaultAgent: 'nope',
      }),
    ).toEqual([
      { code: 'too_small', path: ['name'] },
      { code: 'too_small', path: ['repositories', 0, 'githubRepoId'] },
      { code: 'too_small', path: ['repositories', 0, 'baseBranch'] },
      { code: 'invalid_string', path: ['defaultHostId'] },
      { code: 'invalid_enum_value', path: ['defaultAgent'] },
    ]);
  });

  it('accepts what a create accepts, field for field', () => {
    const body = {
      name: 'Full',
      repositories: [repository(7, true)],
      defaultHostId: uuid,
      defaultAgent: 'codex',
    };
    expect(updateProjectSchema.parse(body)).toEqual(createProjectSchema.parse(body));
  });

  it('infers the same body on the way in and out', () => {
    expectTypeOf<z.input<typeof updateProjectSchema>>().toEqualTypeOf<UpdateBody>();
    expectTypeOf<z.output<typeof updateProjectSchema>>().toEqualTypeOf<UpdateBody>();
  });
});
