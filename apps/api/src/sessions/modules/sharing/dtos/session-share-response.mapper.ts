import { Injectable } from '@nestjs/common';
import type { ResponseMapper } from '@oppenheimer/backend-ddd';
import type { CredentialOwner } from '../../../../auth/domain/scope-context.types';
import type { WorkSessionEntity } from '../../../domain/work-session.entity';
import type { SessionShareEntity } from '../domain/session-share.entity';
import { SessionShareResponseDto, SharedSessionResponseDto } from './session-share.response.dto';

function nameOf(owner: CredentialOwner): string {
  return `${owner.firstName} ${owner.lastName}`.trim() || owner.email;
}

/** A session's share as its owner reads it, and the session as who it is shared with does. */
@Injectable()
export class SessionShareResponseMapper
  implements ResponseMapper<SessionShareEntity, SessionShareResponseDto>
{
  toResponse(
    entity: SessionShareEntity,
    owner: CredentialOwner | null = null,
  ): SessionShareResponseDto {
    const dto = new SessionShareResponseDto();
    dto.id = entity.id;
    dto.sessionId = entity.sessionId;
    dto.slug = entity.slug;
    dto.audience = entity.audience;
    dto.access = entity.access;
    dto.people = entity.people;
    dto.expiresAt = entity.expiresAt?.toISOString() ?? null;
    dto.sharedBy = owner ? { id: owner.id, name: nameOf(owner), email: owner.email } : null;
    dto.updatedAt = entity.updatedAt.toISOString();
    return dto;
  }

  /** What a guest may know: no workspace, project, host or repository. */
  toSharedSession(
    share: SessionShareEntity,
    session: WorkSessionEntity,
    owner: CredentialOwner | null,
  ): SharedSessionResponseDto {
    const dto = new SharedSessionResponseDto();
    dto.name = session.name;
    dto.state = session.stoppedAt !== null ? 'stopped' : 'live';
    dto.access = share.access;
    dto.sharedBy = owner ? nameOf(owner) : null;
    dto.expiresAt = share.expiresAt?.toISOString() ?? null;
    return dto;
  }
}
