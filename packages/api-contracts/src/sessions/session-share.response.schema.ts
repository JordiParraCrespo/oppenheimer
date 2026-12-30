import { SESSION_SHARE_ACCESS, SESSION_SHARE_AUDIENCES } from '@oppenheimer/shared';
import { instantSchema, uuidSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';

/** The person a share acts as. */
export const sessionShareOwnerResponseSchema = z
  .object({
    id: uuidSchema,
    name: z.string().meta({ example: 'Ada Lovelace' }),
    email: z.string().meta({ example: 'ada@example.com' }),
  })
  .meta({ id: 'SessionShareOwnerResponseDto' });

/** How a session is shared, as its workspace's members see it. */
export const sessionShareResponseSchema = z
  .object({
    id: uuidSchema,
    sessionId: uuidSchema,
    slug: z.string().meta({
      description:
        'The share’s address, `/s/<slug>`. It opens nothing on its own: a guest signs in, and is on `people` unless `audience` is `link`.',
    }),
    audience: z.enum(SESSION_SHARE_AUDIENCES).meta({
      description:
        '`people`, only the accounts on `people`; `link`, anyone signed in with the address.',
    }),
    access: z.enum(SESSION_SHARE_ACCESS).meta({
      description:
        '`read` watches the terminal; `write` types into it, as the person who shared it.',
    }),
    people: z
      .array(z.string())
      .meta({ description: 'Emails; empty unless `audience` is `people`.' }),
    expiresAt: instantSchema.nullable().optional().meta({ description: 'No expiry when `null`.' }),
    sharedBy: sessionShareOwnerResponseSchema
      .nullable()
      .optional()
      .meta({ description: 'Who shared it, while their account is active.' }),
    updatedAt: instantSchema,
  })
  .meta({ id: 'SessionShareResponseDto' });

/** `GET /sessions/{id}/share`: the share, or `null` when the session is not shared. */
export const sessionShareStateResponseSchema = z
  .object({
    share: sessionShareResponseSchema
      .nullable()
      .optional()
      .meta({ description: 'Null when the session is not shared.' }),
  })
  .meta({ id: 'SessionShareStateResponseDto' });

/** What a guest may know about the session a share opens, and nothing more. */
export const sharedSessionResponseSchema = z
  .object({
    name: z.string().meta({ example: 'Fix the wallet list empty state' }),
    state: z.enum(['live', 'stopped']).meta({
      description: '`stopped` is tmux gone with the work kept; only a member can restart it.',
    }),
    access: z.enum(SESSION_SHARE_ACCESS),
    sharedBy: z
      .string()
      .nullable()
      .optional()
      .meta({ description: 'Who shared it; null when their account is no longer active.' }),
    expiresAt: instantSchema
      .nullable()
      .optional()
      .meta({ description: 'When it stops opening; null for a share with no end.' }),
  })
  .meta({ id: 'SharedSessionResponseDto' });
