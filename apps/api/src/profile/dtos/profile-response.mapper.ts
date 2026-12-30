import { Injectable } from '@nestjs/common';
import type { ResponseMapper } from '@oppenheimer/backend-ddd';
import type { ListPage } from '../../config/list-page';
import { toListPageResponse } from '../../config/list-page.dto';
import type { UserEntity } from '../../users/domain/user.entity';
import { profileSessionCursor } from '../application/profile-session-cursor.policy';
import type { SessionRecord } from '../database/session.repository.port';
import type { UserSettingsEntity } from '../domain/user-settings.entity';
import { ProfileResponseDto } from './profile.response.dto';
import type { UserSessionPageResponseDto } from './user-session.response.dto';
import { UserSessionResponseDto } from './user-session.response.dto';
import { UserSettingsResponseDto } from './user-settings.response.dto';

/**
 * The settings, and the two things the profile screen reads but does not own: the user
 * aggregate (owned by the users module) and Better Auth's sessions.
 */
@Injectable()
export class ProfileResponseMapper
  implements ResponseMapper<UserSettingsEntity, UserSettingsResponseDto>
{
  toResponse(entity: UserSettingsEntity): UserSettingsResponseDto {
    const dto = new UserSettingsResponseDto();
    dto.userId = entity.userId;
    dto.theme = entity.theme;
    dto.locale = entity.locale;
    dto.density = entity.density;
    dto.weeklyDigest = entity.weeklyDigest;
    dto.productUpdates = entity.productUpdates;
    dto.claudeRemoteControl = entity.claudeRemoteControl;
    dto.attentionIdleSeconds = entity.attentionIdleSeconds;
    dto.createdAt = entity.createdAt.toISOString();
    dto.updatedAt = entity.updatedAt.toISOString();
    return dto;
  }

  /**
   * `avatarUrl` is passed in rather than read off the user: what is persisted
   * is a storage key, and turning it into a loadable URL needs the storage
   * back-end (and, on S3, a signature). Resolving it stays in `AvatarStorageAdapter`
   * so this mapper remains pure.
   */
  toProfileResponse(user: UserEntity, avatarUrl: string | null): ProfileResponseDto {
    const dto = new ProfileResponseDto();
    dto.id = user.id;
    dto.email = user.email;
    dto.firstName = user.firstName;
    dto.lastName = user.lastName;
    dto.phone = user.phone;
    dto.jobTitle = user.jobTitle;
    dto.username = user.username;
    dto.avatarUrl = avatarUrl;
    dto.role = user.role;
    dto.emailVerified = user.emailVerified;
    // Hard-coded rather than read from anywhere: the Better Auth `twoFactor`
    // plugin is not enabled, so there is no enrolment to report. When it is,
    // this reads the user's enrolment instead and the field starts varying.
    dto.twoFactorEnabled = false;
    dto.createdAt = user.createdAt.toISOString();
    dto.updatedAt = user.updatedAt.toISOString();
    return dto;
  }

  toSessionResponse(
    record: SessionRecord,
    currentSessionId: string | null,
  ): UserSessionResponseDto {
    const dto = new UserSessionResponseDto();
    dto.id = record.id;
    dto.ipAddress = record.ipAddress;
    dto.userAgent = record.userAgent;
    dto.current = record.id === currentSessionId;
    dto.createdAt = record.createdAt.toISOString();
    dto.updatedAt = record.updatedAt.toISOString();
    dto.expiresAt = record.expiresAt.toISOString();
    return dto;
  }

  toSessionPageResponse(
    page: ListPage<SessionRecord>,
    limit: number,
    currentSessionId: string | null,
  ): UserSessionPageResponseDto {
    return toListPageResponse(page, limit, profileSessionCursor.encode, (session) =>
      this.toSessionResponse(session, currentSessionId),
    );
  }
}
