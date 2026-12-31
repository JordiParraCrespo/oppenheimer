import { z } from 'zod';
import { SCOPES, type Scope } from '../scopes/index.js';
import { organizationIdSchema } from './ids.js';
import { listPageSchema } from './pagination.schema.js';

/** Zod enum over the scope catalog, so DTOs reject anything unknown. */
export const scopeSchema = z.enum(SCOPES as unknown as [Scope, ...Scope[]]);

/** Whether a token still authenticates (`usable`) or was revoked or expired (`spent`). */
export const API_TOKEN_LIST_STATES = ['usable', 'spent'] as const;
export type ApiTokenListState = (typeof API_TOKEN_LIST_STATES)[number];

/** `GET /tokens/page`: every token of yours, or only those in one state. */
export const listApiTokensPageQuerySchema = listPageSchema.extend({
  state: z.enum(API_TOKEN_LIST_STATES).optional(),
});

export type ListApiTokensPageQueryDto = z.infer<typeof listApiTokensPageQuerySchema>;

/**
 * An IPv4/IPv6 address or CIDR block. Deliberately permissive on the address
 * itself (Node validates it properly at match time) while rejecting obvious
 * junk and prefixes outside the legal range.
 */
const ipOrCidrSchema = z
  .string()
  .trim()
  .min(2)
  .max(49)
  .refine((value) => {
    const [address, prefix, ...rest] = value.split('/');
    if (rest.length > 0) return false;
    if (prefix !== undefined) {
      if (!/^\d{1,3}$/.test(prefix)) return false;
      const bits = Number(prefix);
      const max = address.includes(':') ? 128 : 32;
      if (bits > max) return false;
    }
    return address.includes(':')
      ? /^[0-9a-fA-F:.]+$/.test(address)
      : /^\d{1,3}(\.\d{1,3}){3}$/.test(address);
  }, 'Must be an IPv4/IPv6 address or CIDR block');

export const API_TOKEN_NAME_MAX = 80;

export const createApiTokenSchema = z.object({
  /** Human-readable label shown in the token list. */
  name: z.string().trim().min(1).max(API_TOKEN_NAME_MAX),
  /** Permissions to grant. Must be a subset of what the creator may grant. */
  // No message: a form words it from the issue (`validation.minItems`).
  scopes: z.array(scopeSchema).min(1),
  /**
   * Restrict the token to these organizations. Omit (or pass an empty array)
   * to let it follow the owner's memberships.
   */
  organizationIds: z.array(organizationIdSchema).max(50).optional(),
  /** Lifetime in days. `null` mints a non-expiring token. */
  expiresInDays: z.number().int().min(1).max(3650).nullable().optional(),
  /** Optional source-IP allowlist (addresses or CIDR blocks). */
  ipAllowlist: z.array(ipOrCidrSchema).max(20).optional(),
});

export type CreateApiTokenDto = z.infer<typeof createApiTokenSchema>;
