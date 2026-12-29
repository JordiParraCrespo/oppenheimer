import { Inject, Injectable } from '@nestjs/common';
import type { AccessScope } from '@oppenheimer/backend-authz';
import type { SessionMuteRepositoryPort } from '../database/session-mute.repository.port';
import type { SessionListPage } from '../database/work-session.repository.port';
import type { WorkSessionEntity } from '../domain/work-session.entity';
import type { SessionPageMetaDto, SessionResponseDto } from '../dtos/session.response.dto';
import { WorkSessionResponseMapper } from '../dtos/work-session-response.mapper';
import { SESSION_MUTE_REPOSITORY, SESSION_UNATTENDED_AFTER_MINUTES } from '../sessions.di-tokens';

/**
 * Builds sessions' responses for the person reading them: with the
 * deployment's unattended threshold and the reader's own mutes, so the mapper
 * stays free of settings and storage and a controller needs nothing beyond this.
 */
@Injectable()
export class SessionResponseFactory {
  constructor(
    private readonly mapper: WorkSessionResponseMapper,
    @Inject(SESSION_UNATTENDED_AFTER_MINUTES)
    private readonly unattendedAfterMinutes: number,
    @Inject(SESSION_MUTE_REPOSITORY)
    private readonly mutes: SessionMuteRepositoryPort,
  ) {}

  async toResponse(
    reader: Pick<AccessScope, 'userId'>,
    session: WorkSessionEntity,
    options: { now?: Date; hints?: string[] } = {},
  ): Promise<SessionResponseDto> {
    const muted = await this.mutes.mutedAmong(reader.userId, [session.id]);
    return this.build(session, muted, options);
  }

  /** One read of the reader's mutes for the whole page. */
  async toResponses(
    reader: Pick<AccessScope, 'userId'>,
    sessions: readonly WorkSessionEntity[],
    options: { now?: Date; hints?: string[] } = {},
  ): Promise<SessionResponseDto[]> {
    const muted = await this.mutes.mutedAmong(
      reader.userId,
      sessions.map((session) => session.id),
    );
    return sessions.map((session) => this.build(session, muted, options));
  }

  private build(
    session: WorkSessionEntity,
    muted: ReadonlySet<string>,
    options: { now?: Date; hints?: string[] },
  ): SessionResponseDto {
    return this.mapper.toResponse(session, {
      ...options,
      now: options.now ?? new Date(),
      unattendedAfterMinutes: this.unattendedAfterMinutes,
      muted: muted.has(session.id),
    });
  }

  toPageMeta(page: SessionListPage): SessionPageMetaDto {
    return this.mapper.toPageMeta(page);
  }
}
