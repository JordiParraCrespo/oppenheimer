import {
  asArray,
  asRecord,
  betterAuthFields,
  unwrap,
  unwrapArray,
} from '../auth/infrastructure/better-auth.util';
import type { ListPage } from '../config/list-page';
import { toListPageResponse } from '../config/list-page.dto';
import { accountSessionCursor } from './application/account-session-cursor.policy';
import type { AccountSession } from './database/account-session.repository.port';
import type {
  AdminSessionPageResponseDto,
  AdminSessionResponseDto,
  AdminSuccessResponseDto,
  AdminUserListResponseDto,
  AdminUserResponseDto,
} from './dtos/admin-user.response.dto';
import { AdminUpstreamFailedError } from './infrastructure/admin-error.util';

const fields = betterAuthFields((cause) => new AdminUpstreamFailedError({ cause }));

function toNumberOrNull(value: unknown): number | null {
  return value == null ? null : Number(value);
}

/**
 * Maps what the Better Auth admin plugin returns onto this module's response
 * DTOs. Better Auth owns the `user` and `session` tables, so there is no
 * aggregate here to map to and from — only the plugin's untyped results to
 * narrow.
 */
export class AdminUserMapper {
  static toResponse(input: unknown): AdminUserResponseDto {
    const u = asRecord(input);
    return {
      id: fields.id(u, 'id'),
      email: fields.text(u, 'email'),
      name: String(u.name ?? ''),
      role: (u.role as string | null) ?? null,
      emailVerified: Boolean(u.emailVerified),
      banned: Boolean(u.banned),
      banReason: (u.banReason as string | null) ?? null,
      banExpires: fields.dateOrNull(u, 'banExpires'),
      createdAt: fields.date(u, 'createdAt'),
    };
  }

  /** Unwrap a `{ user }` envelope (or use the root object) and map. */
  static fromEnvelope(input: unknown): AdminUserResponseDto {
    return AdminUserMapper.toResponse(unwrap(input, 'user'));
  }

  /** Map the paginated list result `{ users, total, limit, offset }`. */
  static toListResponse(input: unknown): AdminUserListResponseDto {
    const r = asRecord(input);
    return {
      users: asArray(r.users).map(AdminUserMapper.toResponse),
      total: Number(r.total ?? 0),
      limit: toNumberOrNull(r.limit),
      offset: toNumberOrNull(r.offset),
    };
  }

  static toSessionResponse(input: unknown): AdminSessionResponseDto {
    const s = asRecord(input);
    return {
      id: fields.id(s, 'id'),
      userId: fields.id(s, 'userId'),
      expiresAt: fields.date(s, 'expiresAt'),
      ipAddress: (s.ipAddress as string | null) ?? null,
      userAgent: (s.userAgent as string | null) ?? null,
      createdAt: fields.date(s, 'createdAt'),
    };
  }

  /** The token a session row is revoked by: a credential, for the gateway alone. */
  static toSessionToken(input: unknown): string {
    return fields.id(asRecord(input), 'token');
  }

  /** Map a `{ sessions }` envelope (or a bare array) to a list of sessions. */
  static toSessionsResponse(input: unknown): AdminSessionResponseDto[] {
    return unwrapArray(input, 'sessions').map(AdminUserMapper.toSessionResponse);
  }

  /** Read a Better Auth success/status boolean flag. */
  static toSuccess(input: unknown): AdminSuccessResponseDto {
    const r = asRecord(input);
    return { success: Boolean(r.success ?? r.status) };
  }

  static toSessionPageResponse(
    page: ListPage<AccountSession>,
    limit: number,
  ): AdminSessionPageResponseDto {
    return toListPageResponse(page, limit, accountSessionCursor.encode, (row) =>
      AdminUserMapper.toSessionResponse(row),
    );
  }
}
