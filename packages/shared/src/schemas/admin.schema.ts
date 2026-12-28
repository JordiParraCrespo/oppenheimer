import { z } from 'zod';
import { PLATFORM_ROLES } from '../constants/index.js';
import { absoluteUrlSchema } from './scalars.js';

/**
 * Contracts for the Better Auth admin plugin (super-admin) operations, which the
 * plugin serves under `/api/auth/admin/*`.
 */

export const platformRoleSchema = z.enum(PLATFORM_ROLES);

/** One platform role, or several. An empty list would leave the account with no role. */
const platformRolesSchema = z.union([platformRoleSchema, z.array(platformRoleSchema).min(1)]);

export const listUsersQuerySchema = z.object({
  searchValue: z.string().optional(),
  searchField: z.enum(['email', 'name']).optional(),
  limit: z.number().int().positive().max(100).optional(),
  offset: z.number().int().nonnegative().optional(),
  sortBy: z.string().optional(),
  sortDirection: z.enum(['asc', 'desc']).optional(),
});

// Body-only variants for the REST module (user id comes from the path)

export const adminCreateUserSchema = z.object({
  email: z.string().email(),
  name: z.string().trim().min(1),
  password: z.string().min(8).optional(),
  role: platformRolesSchema.optional(),
});

/** Arbitrary profile fields the admin may update (Better Auth merges `data`). */
export const adminUpdateUserSchema = z.object({
  name: z.string().trim().min(1).optional(),
  firstName: z.string().trim().min(1).optional(),
  lastName: z.string().trim().min(1).optional(),
  image: absoluteUrlSchema.optional(),
});

export const setUserRoleBodySchema = z.object({
  role: platformRolesSchema,
});

export const banUserBodySchema = z.object({
  banReason: z.string().max(500).optional(),
  /** Seconds until the ban expires; omit for a permanent ban. */
  banExpiresIn: z.number().int().positive().optional(),
});

export const setUserPasswordSchema = z.object({
  newPassword: z.string().min(8),
});

export const revokeSessionSchema = z.object({
  /** Id of the session to revoke (from the admin session listing). */
  sessionId: z.string().min(1),
});

export type ListUsersQuery = z.infer<typeof listUsersQuerySchema>;
export type AdminCreateUserDto = z.infer<typeof adminCreateUserSchema>;
export type AdminUpdateUserDto = z.infer<typeof adminUpdateUserSchema>;
export type SetUserRoleBodyDto = z.infer<typeof setUserRoleBodySchema>;
export type BanUserBodyDto = z.infer<typeof banUserBodySchema>;
export type SetUserPasswordDto = z.infer<typeof setUserPasswordSchema>;
export type RevokeSessionDto = z.infer<typeof revokeSessionSchema>;
