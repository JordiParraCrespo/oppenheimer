import { z } from 'zod';
import { instantSchema, uuidSchema } from './scalars.js';

/** Who an access grant is addressed to. */
export const accessGrantPrincipalTypes = ['user', 'team', 'role'] as const;

/**
 * `resourceId` omitted (or null) means every resource of that type within the
 * organization — the strongest grant expressible, and the one `canGrantScope`
 * restricts to callers who already hold it.
 */
export const createAccessGrantSchema = z.object({
  principalType: z.enum(accessGrantPrincipalTypes),
  principalId: uuidSchema,
  resourceType: z.string().min(1).max(100),
  resourceId: uuidSchema.nullable().optional(),
  expiresAt: instantSchema.nullable().optional(),
});

export type CreateAccessGrantDto = z.infer<typeof createAccessGrantSchema>;
