import type { IncomingHttpHeaders } from 'node:http';
import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Clock } from '@oppenheimer/backend-core';
import type {
  AdminCreateUserDto,
  AdminUpdateUserDto,
  ListUsersQuery,
  PlatformRole,
  UserId,
} from '@oppenheimer/shared';
import { recordOf } from '@oppenheimer/shared/json';
import { DELEGATED_SESSION } from '../../auth/auth.di-tokens';
import { auth } from '../../auth/infrastructure/better-auth.config';
import { betterAuthHeaders, splitName } from '../../auth/infrastructure/better-auth.util';
import type { DelegatedSessionPort } from '../../auth/infrastructure/delegated-session.port';
import type {
  AdminSessionResponseDto,
  AdminSuccessResponseDto,
  AdminUserListResponseDto,
  AdminUserResponseDto,
} from '../dtos/admin-user.response.dto';
import type { AdminAuthPort, BanInput, IssuedSession } from './admin-auth.port';
import {
  AdminNotAllowedError,
  AdminSessionNotFoundError,
  invokeAdminApi,
} from './admin-error.util';
import { AdminUserMapper } from './admin-user.mapper';

/** What the admin plugin is asked about, in its own resource and action names. */
type AdminPermission = { session: ['list' | 'revoke'] } | { user: ['delete'] };

/**
 * The admin port, over the Better Auth **admin** plugin (`auth.api.*`). Every
 * call goes through `invokeAdminApi` (see `betterAuthInvoker`).
 */
@Injectable()
export class AdminAuthGateway implements AdminAuthPort {
  constructor(
    @Inject(DELEGATED_SESSION)
    private readonly delegatedSessions: DelegatedSessionPort,
    private readonly configService: ConfigService,
    private readonly clock: Clock,
  ) {}

  async listUsers(
    headers: IncomingHttpHeaders,
    query: Partial<ListUsersQuery>,
  ): Promise<AdminUserListResponseDto> {
    const result = await invokeAdminApi(() =>
      auth.api.listUsers({
        query: {
          searchValue: query.searchValue,
          searchField: query.searchField,
          limit: query.limit,
          offset: query.offset,
          sortBy: query.sortBy,
          sortDirection: query.sortDirection,
        },
        headers: betterAuthHeaders(headers),
      }),
    );
    return AdminUserMapper.toListResponse(result);
  }

  async getUser(headers: IncomingHttpHeaders, userId: UserId): Promise<AdminUserResponseDto> {
    const result = await invokeAdminApi(() =>
      auth.api.getUser({ query: { id: userId }, headers: betterAuthHeaders(headers) }),
    );
    return AdminUserMapper.fromEnvelope(result);
  }

  async createUser(headers: IncomingHttpHeaders, input: AdminCreateUserDto): Promise<UserId> {
    const result = await invokeAdminApi(() =>
      auth.api.createUser({
        body: {
          email: input.email,
          name: input.name,
          password: input.password,
          role: input.role,
          data: splitName(input.name),
        },
        headers: betterAuthHeaders(headers),
      }),
    );
    return AdminUserMapper.fromEnvelope(result).id;
  }

  async updateUser(
    headers: IncomingHttpHeaders,
    userId: UserId,
    data: AdminUpdateUserDto,
  ): Promise<void> {
    await invokeAdminApi(() =>
      auth.api.adminUpdateUser({
        body: { userId, data },
        headers: betterAuthHeaders(headers),
      }),
    );
  }

  async setRole(
    headers: IncomingHttpHeaders,
    userId: UserId,
    role: PlatformRole | PlatformRole[],
  ): Promise<void> {
    await invokeAdminApi(() =>
      auth.api.setRole({
        body: { userId, role },
        headers: betterAuthHeaders(headers),
      }),
    );
  }

  async ban(headers: IncomingHttpHeaders, userId: UserId, input: BanInput): Promise<void> {
    await invokeAdminApi(() =>
      auth.api.banUser({
        body: { userId, banReason: input.banReason, banExpiresIn: input.banExpiresIn },
        headers: betterAuthHeaders(headers),
      }),
    );
    // The ban deleted the user's session rows, delegated ones included, but
    // not the tokens cached for their credentials. Move them onto fresh keys.
    await this.delegatedSessions.invalidateForUser(userId);
  }

  async unban(headers: IncomingHttpHeaders, userId: UserId): Promise<void> {
    await invokeAdminApi(() =>
      auth.api.unbanUser({ body: { userId }, headers: betterAuthHeaders(headers) }),
    );
    // Anything cached since the ban points at a row the ban deleted; without
    // this, every façade call through the user's credentials would fail until
    // the entry expired.
    await this.delegatedSessions.invalidateForUser(userId);
  }

  /**
   * The question alone, never the plugin's `removeUser`: that one deletes the
   * sign-ins and then the row in separate writes, so a row another table still
   * holds is left with nobody able to sign in to it.
   */
  assertMayDeleteUsers(headers: IncomingHttpHeaders): Promise<void> {
    return this.assertMay(headers, { user: ['delete'] });
  }

  async setPassword(
    headers: IncomingHttpHeaders,
    userId: UserId,
    newPassword: string,
  ): Promise<AdminSuccessResponseDto> {
    const result = await invokeAdminApi(() =>
      auth.api.setUserPassword({
        body: { userId, newPassword },
        headers: betterAuthHeaders(headers),
      }),
    );
    return AdminUserMapper.toSuccess(result);
  }

  /**
   * The user's live sessions, read from Postgres. Better Auth's
   * `listUserSessions` is not the list: with `secondaryStorage` it walks the
   * Redis index of cached sessions, which misses every session signed in
   * before the cache existed (they answer from Postgres until they expire) and
   * any whose index entry was lost. The table is the record, read to the end.
   */
  async listSessions(
    headers: IncomingHttpHeaders,
    userId: UserId,
  ): Promise<AdminSessionResponseDto[]> {
    await this.assertMay(headers, { session: ['list'] });
    const context = await auth.$context;
    const rows: Record<string, unknown>[] = [];
    const pageSize = this.sessionPageSize;
    // One instant for the walk, so every page is of the same list.
    const now = this.clock.now().toDate();
    for (let offset = 0; ; offset += pageSize) {
      const page = await context.adapter.findMany<Record<string, unknown>>({
        model: 'session',
        where: [
          { field: 'userId', value: userId },
          { field: 'expiresAt', value: now, operator: 'gt' },
        ],
        sortBy: { field: 'createdAt', direction: 'desc' },
        // Better Auth caps `findMany` at 100 unless told otherwise.
        limit: pageSize,
        offset,
      });
      rows.push(...page);
      if (page.length < pageSize) break;
    }
    return AdminUserMapper.toSessionsResponse(rows);
  }

  assertMayListSessions(headers: IncomingHttpHeaders): Promise<void> {
    return this.assertMay(headers, { session: ['list'] });
  }

  /**
   * The row is found by its id and its owner, straight from the table — so a
   * session the cache index never listed can be revoked, and no list stands
   * between the id and the row — and revoked with its token, which never
   * leaves this method.
   */
  async revokeSessionById(
    headers: IncomingHttpHeaders,
    userId: UserId,
    sessionId: string,
  ): Promise<AdminSuccessResponseDto> {
    await this.assertMay(headers, { session: ['revoke'] });
    const context = await auth.$context;
    const row = await context.adapter.findOne<Record<string, unknown>>({
      model: 'session',
      where: [
        { field: 'id', value: sessionId },
        { field: 'userId', value: userId },
        { field: 'expiresAt', value: this.clock.now().toDate(), operator: 'gt' },
      ],
    });
    if (!row) throw new AdminSessionNotFoundError();
    const sessionToken = AdminUserMapper.toSessionToken(row);

    const result = await invokeAdminApi(() =>
      auth.api.revokeUserSession({
        body: { sessionToken },
        headers: betterAuthHeaders(headers),
      }),
    );
    return AdminUserMapper.toSuccess(result);
  }

  async revokeAllSessions(
    headers: IncomingHttpHeaders,
    userId: UserId,
  ): Promise<AdminSuccessResponseDto> {
    const result = await invokeAdminApi(() =>
      auth.api.revokeUserSessions({ body: { userId }, headers: betterAuthHeaders(headers) }),
    );
    return AdminUserMapper.toSuccess(result);
  }

  /**
   * Through Better Auth's own adapter, as `revokeSessionsOnPasswordReset`
   * does, so its `session.delete.before` hook drops each cached copy. Then the
   * delegated sessions cached for the user's credentials.
   */
  async endSessions(userId: UserId): Promise<void> {
    const context = await auth.$context;
    await context.internalAdapter.deleteUserSessions(userId);
    await this.delegatedSessions.invalidateForUser(userId);
  }

  async impersonate(headers: IncomingHttpHeaders, userId: UserId): Promise<string[]> {
    const { headers: outHeaders } = await invokeAdminApi(() =>
      auth.api.impersonateUser({
        body: { userId },
        headers: betterAuthHeaders(headers),
        returnHeaders: true,
      }),
    );
    return outHeaders.getSetCookie();
  }

  async stopImpersonating(headers: IncomingHttpHeaders): Promise<IssuedSession> {
    const { response, headers: outHeaders } = await invokeAdminApi(() =>
      auth.api.stopImpersonating({ headers: betterAuthHeaders(headers), returnHeaders: true }),
    );
    return { user: AdminUserMapper.fromEnvelope(response), cookies: outHeaders.getSetCookie() };
  }

  private get sessionPageSize(): number {
    return this.configService.getOrThrow<number>('admin.sessionPageSize');
  }

  /**
   * The admin plugin's own answer to whether the caller may do this, asked as a
   * question rather than inferred from a call made for its refusal.
   */
  private async assertMay(
    headers: IncomingHttpHeaders,
    permissions: AdminPermission,
  ): Promise<void> {
    const result = await invokeAdminApi(() =>
      auth.api.userHasPermission({
        body: { permissions },
        headers: betterAuthHeaders(headers),
      }),
    );
    if (!recordOf(result).success) throw new AdminNotAllowedError();
  }
}
