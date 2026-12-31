import { Inject, Injectable } from '@nestjs/common';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { Clock } from '@oppenheimer/backend-core';
import type { SessionMuteRepositoryPort } from '../database/session-mute.repository.port';
import type { SessionListPage } from '../database/work-session.repository.port';
import type { WorkSessionEntity } from '../domain/work-session.entity';
import type {
  PaginatedSessionsResponseDto,
  SentSessionPromptResponseDto,
  SessionResponseDto,
} from '../dtos/session.response.dto';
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
    private readonly clock: Clock,
  ) {}

  async toResponse(
    reader: Pick<AccessScope, 'userId'>,
    session: WorkSessionEntity,
    options: { hints?: string[] } = {},
  ): Promise<SessionResponseDto> {
    const muted = await this.mutes.mutedAmong(reader.userId, [session.id]);
    return this.build(session, muted, this.clock.now().toDate(), options.hints);
  }

  /** One read of the reader's mutes for the whole page. */
  async toResponses(
    reader: Pick<AccessScope, 'userId'>,
    sessions: readonly WorkSessionEntity[],
    options: { hints?: string[] } = {},
  ): Promise<SessionResponseDto[]> {
    const muted = await this.mutes.mutedAmong(
      reader.userId,
      sessions.map((session) => session.id),
    );
    const now = this.clock.now().toDate();
    return sessions.map((session) => this.build(session, muted, now, options.hints));
  }

  private build(
    session: WorkSessionEntity,
    muted: ReadonlySet<string>,
    now: Date,
    hints: string[] | undefined,
  ): SessionResponseDto {
    return this.mapper.toResponse(session, {
      hints,
      now,
      unattendedAfterMinutes: this.unattendedAfterMinutes,
      muted: muted.has(session.id),
    });
  }

  async toPageResponse(
    reader: Pick<AccessScope, 'userId'>,
    page: SessionListPage,
  ): Promise<PaginatedSessionsResponseDto> {
    return this.mapper.toPageResponse(await this.toResponses(reader, page.data), page);
  }

  /** The session a prompt was just typed into, with the prompt's place in its log. */
  async toSentPrompt(
    reader: Pick<AccessScope, 'userId'>,
    session: WorkSessionEntity,
    seq: number,
  ): Promise<SentSessionPromptResponseDto> {
    return this.mapper.toSentPrompt(await this.toResponse(reader, session), seq);
  }
}
