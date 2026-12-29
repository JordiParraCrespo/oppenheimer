import type { SessionCheckoutEntity } from '../domain/checkouts/session-checkout.entity';
import { SessionCheckoutResponseDto } from './session.response.dto';

/** A checkout's place in the session's response (`WorkSessionResponseMapper`). */
export class SessionCheckoutResponseMapper {
  static toResponse(entity: SessionCheckoutEntity): SessionCheckoutResponseDto {
    const dto = new SessionCheckoutResponseDto();
    dto.id = entity.id;
    dto.installationId = entity.installationId;
    dto.githubRepoId = entity.githubRepoId;
    dto.repositoryFullName = entity.repositoryFullName;
    dto.directoryName = entity.directoryName;
    dto.storeDirectoryName = entity.storeDirectoryName;
    dto.mode = entity.mode;
    dto.baseBranch = entity.baseBranch;
    dto.branch = entity.branch;
    return dto;
  }
}
