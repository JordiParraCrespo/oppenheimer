import type { IssuedSessionPreview } from '../commands/issue-session-preview/issue-session-preview.command-handler';
import type { SessionPreviewResponseDto } from './session-preview.response.dto';

export class SessionPreviewResponseMapper {
  static toResponse(issued: IssuedSessionPreview): SessionPreviewResponseDto {
    return { ...issued, expiresAt: issued.expiresAt.toISOString() };
  }
}
