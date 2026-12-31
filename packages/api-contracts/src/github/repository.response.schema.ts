import { instantSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';
import { pageSchema } from '../common/index.js';

/**
 * Nothing here is stored, so `githubRepoId` is the only durable handle: a
 * checkout keys on it and keeps the name only as a display snapshot.
 */
export const repositoryResponseSchema = z
  .object({
    githubRepoId: z
      .number()
      .meta({ description: 'GitHub’s own repository id.', example: 831004242 }),
    name: z.string().meta({ example: 'oppenheimer' }),
    fullName: z.string().meta({ example: 'acme-labs/oppenheimer' }),
    defaultBranch: z
      .string()
      .meta({ description: 'Offered as the default base branch.', example: 'main' }),
    private: z.boolean(),
    archived: z
      .boolean()
      .meta({ description: 'Archived on GitHub: readable, but pushes are refused.' }),
    pushedAt: instantSchema.nullable().meta({
      description:
        'When GitHub last saw a push, for ordering the picker; null when GitHub names none, as for a repository nobody has pushed to.',
    }),
  })
  .meta({ id: 'RepositoryResponseDto' });

export const repositoryBranchResponseSchema = z
  .object({
    name: z.string().meta({ example: 'main' }),
    commitSha: z.string().meta({ example: 'd6cd1e2bd19e03a81132a23b2025920577f84e37' }),
    protected: z.boolean().meta({ description: 'Whether a branch protection rule applies.' }),
    isDefault: z
      .boolean()
      .meta({ description: 'Whether this is the repository’s default branch.' }),
  })
  .meta({ id: 'RepositoryBranchResponseDto' });

/** Where the page is in the listing `q` keeps. */
export const repositoryListMetaSchema = z
  .object({
    total: z.number().int().meta({ description: 'Rows `q` keeps, across every page.' }),
    page: z.number().int().meta({ example: 1 }),
    limit: z.number().int().meta({ description: 'Rows per page, as asked for.', example: 50 }),
    totalPages: z.number().int().meta({ description: 'Pages `q` fills at this `limit`.' }),
  })
  .meta({ id: 'RepositoryListMetaDto' });

/** The same, of a listing GitHub gives a bounded number of pages of. */
export const cappedRepositoryListMetaSchema = repositoryListMetaSchema
  .extend({
    stoppedShort: z.boolean().meta({
      description:
        'GitHub lists more than the ten thousand rows this API reads: `total` counts the ones read, and one that is missing may still exist.',
    }),
  })
  .meta({ id: 'CappedRepositoryListMetaDto' });

/** One page of the repositories an installation covers, in GitHub's order. */
export const repositoryPageResponseSchema = pageSchema(
  repositoryResponseSchema,
  cappedRepositoryListMetaSchema,
).meta({ id: 'RepositoryPageResponseDto' });

/** One page of a repository's branches, the default first. */
export const repositoryBranchPageResponseSchema = pageSchema(
  repositoryBranchResponseSchema,
  cappedRepositoryListMetaSchema,
).meta({ id: 'RepositoryBranchPageResponseDto' });
