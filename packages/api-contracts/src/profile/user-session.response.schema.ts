import { instantSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';
import { listPageMetaSchema, pageSchema } from '../common/index.js';

/**
 * One signed-in device. The session token itself is never exposed — it is a
 * bearer credential, and listing your own devices must not hand out the means
 * to impersonate them.
 *
 * Only devices reach this shape: the sessions minted for API tokens and OAuth
 * clients are marked `delegated` and filtered out by `SessionRepository`.
 */
export const userSessionResponseSchema = z
  .object({
    id: z.string(),
    ipAddress: z
      .string()
      .nullable()
      .meta({ description: 'The address the sign-in came from; null when none was recorded.' }),
    userAgent: z
      .string()
      .nullable()
      .meta({ description: 'The browser or app that signed in; null when none was recorded.' }),
    current: z.boolean().meta({ description: 'True for the session this request was made with.' }),
    createdAt: instantSchema,
    updatedAt: instantSchema.meta({ description: 'Last time the session was seen.' }),
    expiresAt: instantSchema,
  })
  .meta({ id: 'UserSessionResponseDto' });

/** One page of a person’s devices, newest sign-in first. */
export const userSessionPageResponseSchema = pageSchema(
  userSessionResponseSchema,
  listPageMetaSchema,
).meta({ id: 'UserSessionPageResponseDto' });
