import { z } from 'zod';
import { userIdSchema } from './ids.js';
import { uuidSchema } from './scalars.js';

/**
 * The header a console tab names its account with: the user id of one of the
 * accounts signed in on the device. It selects among the session cookies the
 * browser already holds; it never authenticates on its own.
 */
export const ACCOUNT_HEADER = 'X-Oppenheimer-Account';

/**
 * The same selection on a `GET` stream (an `EventSource` cannot send headers):
 * `?account=<user id>` on the API's address.
 */
export const ACCOUNT_QUERY_PARAM = 'account';

/** How many accounts one device holds at once (Better Auth's `multiSession` cap). */
export const DEVICE_ACCOUNTS_MAX = 5;

export const accountIdSchema = userIdSchema;

/** One account signed in on this device. Never carries a session token. */
export const deviceAccountSchema = z.object({
  userId: uuidSchema,
  name: z.string(),
  email: z.string(),
  image: z.string().nullable(),
  workspace: z.object({ name: z.string(), slug: z.string() }).nullable(),
  /** The account a request without the header acts as (the main session cookie's). */
  isDefault: z.boolean(),
  /** Its session on this device has expired: listed so it can be signed in again, never acted as. */
  sessionExpired: z.boolean(),
});

export type DeviceAccount = z.infer<typeof deviceAccountSchema>;
