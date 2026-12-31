import { instantSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';
import { listPageMetaSchema, pageSchema } from '../common/index.js';

/** Response contract for a workspace (Better Auth team) inside an organization. */
export const workspaceResponseSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    organizationId: z.string(),
    createdAt: instantSchema,
    updatedAt: instantSchema
      .nullable()
      .meta({ description: 'When it last changed; null when no change was recorded.' }),
  })
  .meta({ id: 'WorkspaceResponseDto' });

export const workspaceMemberResponseSchema = z
  .object({
    id: z.string(),
    teamId: z.string(),
    userId: z.string(),
    createdAt: instantSchema,
  })
  .meta({ id: 'WorkspaceMemberResponseDto' });

/** One page of workspaces, oldest first. */
export const workspacePageResponseSchema = pageSchema(
  workspaceResponseSchema,
  listPageMetaSchema,
).meta({ id: 'WorkspacePageResponseDto' });
