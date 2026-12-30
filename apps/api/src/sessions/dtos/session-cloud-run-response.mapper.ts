import type { SessionCloudRunEntity } from '../domain/cloud/session-cloud-run.entity';
import { SessionCloudRunResponseDto } from './session.response.dto';

/** The vendor half's place in the session's response (`WorkSessionResponseMapper`). */
export class SessionCloudRunResponseMapper {
  static toResponse(entity: SessionCloudRunEntity): SessionCloudRunResponseDto {
    const dto = new SessionCloudRunResponseDto();
    dto.provider = entity.provider;
    dto.url = entity.url;
    dto.repositoryUrl = entity.repositoryUrl;
    dto.status = entity.status;
    dto.branch = entity.branch;
    dto.pullRequestUrl = entity.pullRequestUrl;
    dto.syncedAt = entity.syncedAt.toISOString();
    return dto;
  }
}
