import { instantSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';
import { listPageMetaSchema, pageSchema } from '../common/index.js';

export const roleResponseSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    description: z
      .string()
      .nullable()
      .meta({ description: 'What the role is for; null when nobody wrote it.' }),
    isSystem: z.boolean().meta({ description: 'System roles cannot be deleted or renamed.' }),
    organizationId: z.string().nullable().optional().meta({
      description:
        'Owning organization, or null for a global role template shared by every tenant.',
    }),
    permissions: z
      .array(z.record(z.string(), z.unknown()))
      .meta({ description: 'CASL permission rules granted by this role.' }),
    createdAt: instantSchema,
    updatedAt: instantSchema,
  })
  .meta({ id: 'RoleResponseDto' });

export const rolePaginationMetaSchema = z
  .object({
    total: z.number(),
    page: z.number(),
    limit: z.number(),
    totalPages: z.number(),
  })
  .meta({ id: 'RolePaginationMetaDto' });

export const paginatedRolesResponseSchema = pageSchema(
  roleResponseSchema,
  rolePaginationMetaSchema,
).meta({ id: 'PaginatedRolesResponseDto' });

/** One page of the roles a person holds, by name. */
export const userRolePageResponseSchema = pageSchema(roleResponseSchema, listPageMetaSchema).meta({
  id: 'UserRolePageResponseDto',
});
