import { accessGrantPrincipalTypes } from '@oppenheimer/shared';
import { instantSchema, uuidSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';
import { pageSchema } from '../common/index.js';

export const accessGrantResponseSchema = z
  .object({
    id: uuidSchema,
    organizationId: uuidSchema,
    principalType: z.enum(accessGrantPrincipalTypes),
    principalId: uuidSchema,
    resourceType: z.string().meta({ description: 'A registry subject.', example: 'Project' }),
    resourceId: uuidSchema
      .nullable()
      .optional()
      .meta({ description: 'Null grants every resource of that type within the organization.' }),
    grantedBy: uuidSchema,
    expiresAt: instantSchema
      .nullable()
      .optional()
      .meta({ description: 'When it stops counting; null for a grant that never expires.' }),
    createdAt: instantSchema,
  })
  .meta({ id: 'AccessGrantResponseDto' });

export const accessGrantPaginationMetaSchema = z
  .object({
    total: z.number(),
    page: z.number(),
    limit: z.number(),
    totalPages: z.number(),
  })
  .meta({ id: 'AccessGrantPaginationMetaDto' });

export const paginatedAccessGrantsResponseSchema = pageSchema(
  accessGrantResponseSchema,
  accessGrantPaginationMetaSchema,
).meta({ id: 'PaginatedAccessGrantsResponseDto' });
