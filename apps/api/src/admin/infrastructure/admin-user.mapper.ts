import type { UserId } from '@oppenheimer/shared';
import { listOf, recordOf } from '@oppenheimer/shared/json';
import { betterAuthFields, unwrap, unwrapArray } from '../../auth/infrastructure/better-auth.util';
import type {
  AdminSessionResponseDto,
  AdminSuccessResponseDto,
  AdminUserListResponseDto,
  AdminUserResponseDto,
} from '../dtos/admin-user.response.dto';
import { AdminUpstreamFailedError } from './admin-error.util';

/** An account as the plugin answers it, its id typed for what acts on it next. */
type AdminAccount = AdminUserResponseDto & { id: UserId };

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
  static toResponse(input: unknown): AdminAccount {
    const u = recordOf(input);
    return {
      id: fields.userId(u, 'id'),
      email: fields.text(u, 'email'),
      name: String(u.name ?? ''),
      role: (u.role as string | null) ?? null,
      emailVerified: Boolean(u.emailVerified),
      banned: Boolean(u.banned),
      banReason: (u.banReason as string | null) ?? null,
      banExpires: fields.dateOrNull(u, 'banExpires')?.toISOString() ?? null,
      createdAt: fields.date(u, 'createdAt').toISOString(),
    };
  }

  /** Unwrap a `{ user }` envelope (or use the root object) and map. */
  static fromEnvelope(input: unknown): AdminAccount {
    return AdminUserMapper.toResponse(unwrap(input, 'user'));
  }

  /** Map the paginated list result `{ users, total, limit, offset }`. */
  static toListResponse(input: unknown): AdminUserListResponseDto {
    const r = recordOf(input);
    return {
      users: listOf(r.users).map(AdminUserMapper.toResponse),
      total: Number(r.total ?? 0),
      limit: toNumberOrNull(r.limit),
      offset: toNumberOrNull(r.offset),
    };
  }

  static toSessionResponse(input: unknown): AdminSessionResponseDto {
    const s = recordOf(input);
    return {
      id: fields.id(s, 'id'),
      userId: fields.id(s, 'userId'),
      expiresAt: fields.date(s, 'expiresAt').toISOString(),
      ipAddress: (s.ipAddress as string | null) ?? null,
      userAgent: (s.userAgent as string | null) ?? null,
      createdAt: fields.date(s, 'createdAt').toISOString(),
    };
  }

  /** The token a session row is revoked by: a credential, for the gateway alone. */
  static toSessionToken(input: unknown): string {
    return fields.id(recordOf(input), 'token');
  }

  /** Map a `{ sessions }` envelope (or a bare array) to a list of sessions. */
  static toSessionsResponse(input: unknown): AdminSessionResponseDto[] {
    return unwrapArray(input, 'sessions').map(AdminUserMapper.toSessionResponse);
  }

  /** Read a Better Auth success/status boolean flag. */
  static toSuccess(input: unknown): AdminSuccessResponseDto {
    const r = recordOf(input);
    return { success: Boolean(r.success ?? r.status) };
  }
}
