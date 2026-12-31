import type { SessionEventPage } from '../database/work-session.repository.port';
import type { WorkSessionEventEntity } from '../domain/work-session-event.entity';
import {
  type SessionEventPageResponseDto,
  SessionEventResponseDto,
} from './session-event.response.dto';

/** A log entry as the console reads it. */
export class WorkSessionEventResponseMapper {
  static toResponse(entity: WorkSessionEventEntity): SessionEventResponseDto {
    const dto = new SessionEventResponseDto();
    dto.id = entity.id;
    dto.sessionId = entity.sessionId;
    dto.seq = entity.seq;
    dto.source = entity.source;
    dto.kind = entity.kind;
    dto.payload = entity.payload;
    dto.occurredAt = entity.occurredAt.toISOString();
    dto.recordedAt = entity.recordedAt.toISOString();
    return dto;
  }

  /** A page of the log, oldest first, and the `seq` to ask after next. */
  static toPageResponse(page: SessionEventPage): SessionEventPageResponseDto {
    return {
      data: page.events.map((event) => WorkSessionEventResponseMapper.toResponse(event)),
      nextSeq: page.nextSeq,
    };
  }
}
