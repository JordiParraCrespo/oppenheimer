import type { ListPage } from '../../config/list-page';
import { toListPageResponse } from '../../config/list-page.dto';
import { accountSessionCursor } from '../application/account-session-cursor.policy';
import type { AccountSession } from '../database/account-session.repository.port';
import type {
  AdminSessionPageResponseDto,
  AdminSessionResponseDto,
} from './admin-user.response.dto';

/** An account's sessions as this module's own table read answers them; Better Auth's answers are `AdminUserMapper`'s. */
export class AdminSessionResponseMapper {
  static toResponse(session: AccountSession): AdminSessionResponseDto {
    return {
      id: session.id,
      userId: session.userId,
      expiresAt: session.expiresAt.toISOString(),
      ipAddress: session.ipAddress,
      userAgent: session.userAgent,
      createdAt: session.createdAt.toISOString(),
    };
  }

  static toPageResponse(
    page: ListPage<AccountSession>,
    limit: number,
  ): AdminSessionPageResponseDto {
    return toListPageResponse(page, limit, accountSessionCursor.encode, (session) =>
      AdminSessionResponseMapper.toResponse(session),
    );
  }
}
