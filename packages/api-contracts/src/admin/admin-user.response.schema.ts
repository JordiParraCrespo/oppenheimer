import { instantSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';
import { listPageMetaSchema, pageSchema } from '../common/index.js';

export const adminUserResponseSchema = z
  .object({
    id: z.string(),
    email: z.string(),
    name: z.string(),
    role: z
      .string()
      .nullable()
      .meta({ description: 'Global role name(s). Null for an account with none.' }),
    emailVerified: z.boolean(),
    banned: z.boolean(),
    banReason: z
      .string()
      .nullable()
      .meta({ description: 'Why the account is banned; null when it is not.' }),
    banExpires: instantSchema.nullable().meta({
      description:
        'When the ban ends; null when the account is not banned, and for a ban with no end.',
    }),
    createdAt: instantSchema,
  })
  .meta({ id: 'AdminUserResponseDto' });

export const adminUserListResponseSchema = z
  .object({
    users: z.array(adminUserResponseSchema),
    total: z.number(),
    limit: z
      .number()
      .nullable()
      .meta({ description: 'The `limit` asked for; null when none was.' }),
    offset: z
      .number()
      .nullable()
      .meta({ description: 'The `offset` asked for; null when none was, or it was 0.' }),
  })
  .meta({ id: 'AdminUserListResponseDto' });

export const adminSessionResponseSchema = z
  .object({
    id: z.string(),
    userId: z.string(),
    // The session token is deliberately NOT exposed: it is a bearer credential
    // that the `bearer` plugin accepts as `Authorization: Bearer <token>`, so
    // returning it would let this read-only listing hand out the means to
    // impersonate any device. Revocation works by session id server-side.
    expiresAt: instantSchema,
    ipAddress: z
      .string()
      .nullable()
      .meta({ description: 'The address the sign-in came from; null when none was recorded.' }),
    userAgent: z
      .string()
      .nullable()
      .meta({ description: 'The browser or app that signed in; null when none was recorded.' }),
    createdAt: instantSchema,
  })
  .meta({ id: 'AdminSessionResponseDto' });

export const adminSuccessResponseSchema = z
  .object({
    success: z.boolean(),
  })
  .meta({ id: 'AdminSuccessResponseDto' });

/** One page of an account’s live sessions, newest sign-in first. */
export const adminSessionPageResponseSchema = pageSchema(
  adminSessionResponseSchema,
  listPageMetaSchema,
).meta({ id: 'AdminSessionPageResponseDto' });
