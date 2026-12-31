import { CODING_AGENT_IDS } from '@oppenheimer/shared/agents';
import { instantSchema, uuidSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';
import { pageSchema } from '../common/index.js';

/** One repository a project holds, in the project's order. */
export const projectRepositoryResponseSchema = z
  .object({
    installationId: uuidSchema.meta({
      description: 'Our `github_installation` row, not GitHub’s number.',
    }),
    githubRepoId: z.string().meta({
      description: 'GitHub’s repository id, as a string because the column is a bigint.',
      example: '821374923',
    }),
    repositoryFullName: z.string().meta({
      description:
        '`owner/repo` as GitHub spelled it when the project was last saved. Display only.',
      example: 'acme/xrp-mobile',
    }),
    baseBranch: z
      .string()
      .meta({ description: 'What a session’s branch is created from.', example: 'main' }),
    isDefault: z
      .boolean()
      .meta({ description: 'Offered to a new session. The API never applies it.' }),
  })
  .meta({ id: 'ProjectRepositoryResponseDto' });

export const projectResponseSchema = z
  .object({
    id: uuidSchema,
    organizationId: uuidSchema,
    name: z.string().meta({
      description: 'Display name. Free to change; the slug does not follow it.',
      example: 'xrp-mobile',
    }),
    slug: z.string().meta({
      description:
        'The project’s stable handle, derived once from its first name. It never changes and is never reissued, archived projects included.',
      example: 'xrp-mobile',
    }),
    repositories: z.array(projectRepositoryResponseSchema),
    defaultHostId: uuidSchema.nullable().optional().meta({
      description:
        'The host a new session is offered. A suggestion, never a grant: a session on it still needs the caller to be able to use it. Null when none is set.',
    }),
    // A string where the document lists the catalog: a stored agent outlives the
    // catalog entry it was picked from.
    defaultAgent: z
      .string()
      .meta({ enum: [...CODING_AGENT_IDS] })
      .nullable()
      .optional()
      .meta({
        description:
          'The agent a new session is offered, from the coding-agent catalog. Null when none is set.',
        example: 'claude-code',
      }),
    isUnassigned: z.boolean().meta({
      description:
        'The workspace’s Unassigned project: where a session that names no project is listed. One per workspace; it cannot be renamed or archived.',
    }),
    createdAt: instantSchema,
    updatedAt: instantSchema,
  })
  .meta({ id: 'ProjectResponseDto' });

export const projectPageMetaSchema = z
  .object({
    total: z.number().int().meta({ description: 'How many projects match the filters in all.' }),
    limit: z.number().int().meta({ description: 'Projects per page, as asked for.', example: 50 }),
    nextCursor: z.string().nullable().meta({
      description:
        'Send it back as `cursor`, with the same filters, for the page after this one. Null on the last page.',
    }),
  })
  .meta({ id: 'ProjectPageMetaDto' });

/** One page of the projects, newest first. */
export const projectPageResponseSchema = pageSchema(
  projectResponseSchema,
  projectPageMetaSchema,
).meta({ id: 'ProjectPageResponseDto' });
