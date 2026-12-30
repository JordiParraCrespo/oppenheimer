import { z } from 'zod';

/**
 * The caller's own effective authorization, served so a client can gate its UI
 * (which routes to show in the sidebar) without waiting for each page's query
 * to 403. It is the union of every role assigned to the caller — the same set
 * the `PoliciesGuard` checks server-side — not what they may grant to others.
 */
export const myPermissionsResponseSchema = z
  .object({
    permissions: z
      .array(z.record(z.string(), z.unknown()))
      .meta({ description: 'CASL permission rules the caller effectively holds.' }),
  })
  .meta({ id: 'MyPermissionsResponseDto' });
