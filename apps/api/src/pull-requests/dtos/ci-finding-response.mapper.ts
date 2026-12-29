import { Injectable } from '@nestjs/common';
import type { ResponseMapper } from '@oppenheimer/backend-ddd';
import type { CiFindingEntity } from '../domain/ci-finding.entity';
import { CiFindingResponseDto } from './ci-finding.response.dto';

@Injectable()
export class CiFindingResponseMapper
  implements ResponseMapper<CiFindingEntity, CiFindingResponseDto>
{
  toResponse(entity: CiFindingEntity): CiFindingResponseDto {
    const dto = new CiFindingResponseDto();
    dto.id = entity.id;
    dto.check = entity.check;
    dto.headSha = entity.headSha;
    dto.rootCause = entity.rootCause;
    dto.relation = entity.relation;
    dto.flake = entity.flake;
    dto.action = entity.action;
    dto.next = entity.next;
    dto.confidence = entity.confidence;
    dto.evidence = [...entity.evidence];
    dto.recordedByBotId = entity.recordedByBotId;
    dto.updatedAt = entity.updatedAt.toISOString();
    return dto;
  }
}
