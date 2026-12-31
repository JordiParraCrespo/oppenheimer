import { GITHUB_TOKEN_KINDS } from '@oppenheimer/shared';
import { instantSchema, uuidSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';
import { listPageMetaSchema, pageSchema } from '../common/index.js';
import { repositoryListMetaSchema } from './repository.response.schema.js';

export const githubTokenRepositorySchema = z
  .object({
    githubRepoId: z
      .number()
      .meta({ description: 'GitHub’s own repository id.', example: 831004242 }),
    fullName: z.string().meta({ example: 'acme-labs/billing' }),
    private: z.boolean(),
  })
  .meta({ id: 'GithubTokenRepositoryDto' });

/** One of the caller's own GitHub tokens. Its secret is never answered. */
export const githubTokenResponseSchema = z
  .object({
    id: uuidSchema,
    label: z.string().meta({ example: 'acme: billing repo' }),
    kind: z
      .enum(GITHUB_TOKEN_KINDS)
      .meta({ description: 'From GitHub’s prefix: `github_pat_` fine-grained, `ghp_` classic.' }),
    login: z
      .string()
      .meta({ description: 'The GitHub account the token belongs to.', example: 'jordiparra' }),
    scopes: z.string().nullable().meta({
      description: 'A classic token’s scopes, as GitHub lists them; null for the others.',
      example: 'repo, read:org',
    }),
    expiresAt: instantSchema
      .nullable()
      .meta({ description: 'Null for a token GitHub says never expires.' }),
    checkedAt: instantSchema.meta({ description: 'When GitHub was last asked.' }),
    refusedAt: instantSchema
      .nullable()
      .meta({ description: 'When GitHub last refused the token; null while it is accepted.' }),
    usable: z
      .boolean()
      .meta({
        description:
          'Not refused and not past its expiry: it can be chosen to read. It does not say whether this server can still open the token; checking it does.',
      }),
    repositories: z.array(githubTokenRepositorySchema).meta({
      description:
        'What the token opened when it was last checked, archived ones aside. A check reads the thousand pushed to last.',
    }),
    stoppedShort: z.boolean().meta({
      description:
        'The token opens more than the thousand repositories a check reads: one missing from `repositories` may still be one it opens.',
    }),
    createdAt: instantSchema,
  })
  .meta({ id: 'GithubTokenResponseDto' });

/** A repository the caller's tokens open, and the token that reads it now. */
export const githubTokenReadsResponseSchema = z
  .object({
    githubRepoId: z
      .number()
      .meta({ description: 'GitHub’s own repository id.', example: 831004242 }),
    fullName: z.string().meta({ example: 'acme-labs/billing' }),
    private: z.boolean(),
    tokenId: uuidSchema.nullable().meta({
      description:
        'The token chosen to read it now; null when no usable token opens it. One this server can no longer open may be named, and is passed over.',
    }),
    pinned: z
      .boolean()
      .meta({ description: 'Whether the caller pinned that token to this repository.' }),
  })
  .meta({ id: 'GithubTokenReadsResponseDto' });

/** One page of a person’s GitHub tokens, oldest first. */
export const githubTokenPageResponseSchema = pageSchema(
  githubTokenResponseSchema,
  listPageMetaSchema,
).meta({ id: 'GithubTokenPageResponseDto' });

/** Where the page is among the repositories the caller's tokens open. */
export const githubTokenReadsMetaSchema = repositoryListMetaSchema
  .extend({
    stoppedShort: z.boolean().meta({
      description:
        'One of the tokens opens more than the thousand repositories a check reads: `total` counts the ones read, and one that is missing may still be opened.',
    }),
  })
  .meta({ id: 'GithubTokenReadsMetaDto' });

/** One page of the repositories the caller's tokens open, by name. */
export const githubTokenReadsPageResponseSchema = pageSchema(
  githubTokenReadsResponseSchema,
  githubTokenReadsMetaSchema,
).meta({ id: 'GithubTokenReadsPageResponseDto' });
