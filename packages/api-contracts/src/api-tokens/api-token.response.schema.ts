import { SCOPES } from '@oppenheimer/shared';
import { instantSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';
import { listPageMetaSchema, pageSchema } from '../common/index.js';

export const apiTokenResponseSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    prefix: z.string().meta({
      description: 'Non-secret display prefix. The secret itself is shown only once, at creation.',
      example: 'oppenheimer_pat_a1b2c3',
    }),
    scopes: z
      .array(z.enum(SCOPES))
      .meta({ description: 'Granted permissions.', example: ['users:read', 'roles:write'] }),
    organizationIds: z.array(z.string()).nullable().meta({
      description:
        'Organizations this token is restricted to. Null means it follows the owner’s memberships.',
    }),
    ipAllowlist: z
      .array(z.string())
      .nullable()
      .meta({ description: 'Source addresses or CIDR blocks the token may be used from.' }),
    expiresAt: instantSchema.nullable(),
    lastUsedAt: instantSchema.nullable(),
    revokedAt: instantSchema.nullable(),
    createdAt: instantSchema,
  })
  .meta({ id: 'ApiTokenResponseDto' });

/**
 * Returned only by `POST /v1/tokens`. This is the single moment the secret
 * exists outside the caller's hands — it is not recoverable afterwards.
 */
export const createdApiTokenResponseSchema = apiTokenResponseSchema
  .extend({
    token: z.string().meta({
      description: 'The token secret. Shown once — store it now, it cannot be retrieved again.',
      example: 'oppenheimer_pat_x7Yq…',
    }),
  })
  .meta({ id: 'CreatedApiTokenResponseDto' });

/** One page of a person’s API tokens, newest first. */
export const apiTokenPageResponseSchema = pageSchema(
  apiTokenResponseSchema,
  listPageMetaSchema,
).meta({ id: 'ApiTokenPageResponseDto' });
