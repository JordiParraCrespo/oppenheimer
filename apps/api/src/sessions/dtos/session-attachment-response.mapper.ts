import type { SessionAttachmentDto } from '@oppenheimer/shared';
import type { SessionFileMediaType } from '@oppenheimer/shared/protocol';

/** A file a session's first task carries, as its upload answers it. */
export class SessionAttachmentResponseMapper {
  /** What `POST /sessions/attachments` answers for an upload it staged. */
  static toResponse(
    id: string,
    mediaType: SessionFileMediaType,
    data: Buffer,
  ): SessionAttachmentDto {
    return { id, mediaType, size: data.length };
  }
}
