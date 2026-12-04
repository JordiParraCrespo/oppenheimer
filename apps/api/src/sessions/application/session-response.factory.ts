import { Inject, Injectable } from '@nestjs/common';
import type { SessionListPage } from '../database/work-session.repository.port';
import type { WorkSessionEntity } from '../domain/work-session.entity';
import type { SessionPageMetaDto, SessionResponseDto } from '../dtos/session.response.dto';
import { SESSION_UNATTENDED_AFTER_MINUTES } from '../sessions.di-tokens';
import { WorkSessionMapper } from '../work-session.mapper';

/**
 * Builds a session's response with the deployment's unattended threshold, so
 * the mapper stays free of settings and a controller needs nothing beyond this.
 */
@Injectable()
export class SessionResponseFactory {
  constructor(
    private readonly mapper: WorkSessionMapper,
    @Inject(SESSION_UNATTENDED_AFTER_MINUTES)
    private readonly unattendedAfterMinutes: number,
  ) {}

  toResponse(
    session: WorkSessionEntity,
    options: { now?: Date; hints?: string[] } = {},
  ): SessionResponseDto {
    return this.mapper.toResponse(session, {
      ...options,
      unattendedAfterMinutes: this.unattendedAfterMinutes,
    });
  }

  toPageMeta(page: SessionListPage): SessionPageMetaDto {
    return this.mapper.toPageMeta(page);
  }
}
