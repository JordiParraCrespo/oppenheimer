import { uuidSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';

export const deviceAccountWorkspaceResponseSchema = z
  .object({
    name: z.string(),
    slug: z.string(),
  })
  .meta({ id: 'DeviceAccountWorkspaceResponseDto' });

/** One account signed in on this device. Never its session token. */
export const deviceAccountResponseSchema = z
  .object({
    userId: uuidSchema,
    name: z.string(),
    email: z.string(),
    image: z
      .string()
      .nullable()
      .meta({ description: 'The account’s picture; null when it has none.' }),
    workspace: deviceAccountWorkspaceResponseSchema
      .nullable()
      .meta({ description: 'The workspace its session is in; null when it is in none.' }),
    isDefault: z.boolean().meta({
      description:
        'The account a request without the `X-Oppenheimer-Account` header acts as (the main session cookie’s).',
    }),
    sessionExpired: z.boolean().meta({
      description:
        'Its session on this device has expired: listed so it can be signed in again; naming it answers AUTH_003.',
    }),
  })
  .meta({ id: 'DeviceAccountResponseDto' });

export const deviceAccountsResponseSchema = z
  .object({
    accounts: z.array(deviceAccountResponseSchema),
  })
  .meta({ id: 'DeviceAccountsResponseDto' });
