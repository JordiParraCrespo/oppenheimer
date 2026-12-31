import { Injectable } from '@nestjs/common';
import type { ResponseMapper } from '@oppenheimer/backend-ddd';
import type { ListPage } from '../../config/list-page';
import { toListPageResponse } from '../../config/list-page.dto';
import { apiTokenCursor } from '../application/api-token-cursor.policy';
import type { ApiTokenEntity } from '../domain/api-token.entity';
import type { ApiTokenPageResponseDto } from './api-token.response.dto';
import { ApiTokenResponseDto, type CreatedApiTokenResponseDto } from './api-token.response.dto';

/**
 * A token as it is listed. `toResponse` deliberately has no way to emit the secret: only
 * a mint ever holds one, and its answer is `toCreatedResponse`.
 */
@Injectable()
export class ApiTokenResponseMapper implements ResponseMapper<ApiTokenEntity, ApiTokenResponseDto> {
  toResponse(entity: ApiTokenEntity): ApiTokenResponseDto {
    const dto = new ApiTokenResponseDto();
    dto.id = entity.id;
    dto.name = entity.name;
    dto.prefix = entity.prefix;
    dto.scopes = entity.scopes;
    dto.organizationIds = entity.organizationIds;
    dto.ipAllowlist = entity.ipAllowlist;
    dto.expiresAt = entity.expiresAt?.toISOString() ?? null;
    dto.lastUsedAt = entity.lastUsedAt?.toISOString() ?? null;
    dto.revokedAt = entity.revokedAt?.toISOString() ?? null;
    dto.createdAt = entity.createdAt.toISOString();
    return dto;
  }

  /** A token just minted, with its secret: the one answer that shows it. */
  toCreatedResponse(entity: ApiTokenEntity, secret: string): CreatedApiTokenResponseDto {
    return { ...this.toResponse(entity), token: secret };
  }

  toPageResponse(page: ListPage<ApiTokenEntity>, limit: number): ApiTokenPageResponseDto {
    return toListPageResponse(page, limit, apiTokenCursor.encode, (row) => this.toResponse(row));
  }
}
