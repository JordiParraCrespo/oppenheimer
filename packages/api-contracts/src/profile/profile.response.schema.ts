import { instantSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';

/**
 * The caller's own account, as the profile screen needs it.
 *
 * Richer than `UserResponseDto`: that one is the user *directory*, which other
 * people read, so it carries no phone, job title or avatar. This is only ever returned to
 * the account's owner.
 */
export const profileResponseSchema = z
  .object({
    id: z.string(),
    email: z.string().meta({
      description:
        'Read-only here — `POST /profile/email` sends a link to a new address, which moves the account when followed.',
    }),
    firstName: z.string(),
    lastName: z.string(),
    phone: z.string().nullable().meta({ description: 'Null when none is set.' }),
    jobTitle: z.string().nullable().meta({ description: 'Null when none is set.' }),
    username: z.string().nullable().meta({
      description:
        'The handle session logs and commit trailers carry; unique across accounts. Null until one is chosen.',
    }),
    avatarUrl: z
      .string()
      .nullable()
      .meta({ description: 'Where the picture is; null when there is none.' }),
    role: z.string(),
    emailVerified: z.boolean(),
    twoFactorEnabled: z.boolean().meta({
      description:
        'Always false: two-factor authentication is not enabled on this deployment. Present so a client can render the control without probing for the field.',
    }),
    createdAt: instantSchema,
    updatedAt: instantSchema,
  })
  .meta({ id: 'ProfileResponseDto' });
