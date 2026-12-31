import { Injectable } from '@nestjs/common';
import { toPageMeta } from '@oppenheimer/backend-core';
import type { SessionDecision } from '@oppenheimer/shared';
import type { SessionListPage } from '../database/work-session.repository.port';
import { encodeSessionListCursor } from '../domain/session-list-cursor.policy';
import type { WorkSessionEntity } from '../domain/work-session.entity';
import {
  type PaginatedSessionsResponseDto,
  type SentSessionPromptResponseDto,
  SessionPageMetaDto,
  SessionResponseDto,
} from './session.response.dto';
import { SessionCheckoutResponseMapper } from './session-checkout-response.mapper';
import { SessionCloudRunResponseMapper } from './session-cloud-run-response.mapper';
import type { SessionDecisionResponseDto } from './session-decision.response.dto';

/**
 * A session as its reads answer it. `state` is the **derived group** the
 * sidebar shows, not the stored lifecycle, computed from columns the fold
 * projects: a listing walks no log.
 */
@Injectable()
// Not `ResponseMapper`: `SessionResponseFactory` adds the unattended threshold.
export class WorkSessionResponseMapper {
  toPageResponse(data: SessionResponseDto[], page: SessionListPage): PaginatedSessionsResponseDto {
    return { data, meta: this.toPageMeta(page) };
  }

  toSentPrompt(session: SessionResponseDto, seq: number): SentSessionPromptResponseDto {
    return { seq, session };
  }

  private toPageMeta(page: SessionListPage): SessionPageMetaDto {
    const meta = new SessionPageMetaDto();
    meta.limit = page.limit;
    meta.nextCursor = page.nextCursor ? encodeSessionListCursor(page.nextCursor) : null;
    if (page.total !== undefined && page.page !== undefined) {
      Object.assign(meta, toPageMeta({ count: page.total, page: page.page, limit: page.limit }));
    }
    return meta;
  }

  /**
   * `hints` rides the session rather than a second envelope because the console
   * renders the row it just changed. `unattendedAfterMinutes` is the
   * deployment's setting, and `muted` the reader's own mute, both handed in by
   * `SessionResponseFactory`: a muted session is never unattended for them.
   */
  toResponse(
    entity: WorkSessionEntity,
    options: { unattendedAfterMinutes: number; muted: boolean; now: Date; hints?: string[] },
  ): SessionResponseDto {
    const { now } = options;
    const dto = new SessionResponseDto();
    dto.id = entity.id;
    dto.organizationId = entity.organizationId;
    dto.projectId = entity.projectId;
    dto.hostId = entity.hostId;
    dto.name = entity.name;
    dto.slug = entity.slug;
    dto.agent = entity.agent;
    dto.place = entity.place;
    dto.folderPath = entity.folderPath;
    dto.cloudSessionId = entity.cloudSessionId;
    dto.launch = {
      model: entity.launch.model,
      permission: entity.launch.permission,
      effort: entity.launch.effort,
      remoteProject: entity.launch.remoteProject,
    };
    dto.state = entity.group(now);
    dto.lifecycle = entity.state;
    dto.cwdCheckoutId = entity.cwdCheckoutId;
    dto.agentSessionId = entity.agentSessionId;
    dto.lastEventAt = entity.lastEventAt?.toISOString() ?? null;
    dto.observedSince = entity.fold.observedSince?.toISOString() ?? null;
    dto.stateSeq = entity.stateSeq;
    dto.stoppedAt = entity.stoppedAt?.toISOString() ?? null;
    dto.createdAt = entity.createdAt.toISOString();
    dto.updatedAt = entity.updatedAt.toISOString();
    dto.hints = options.hints ?? [];
    const { closeRequest, closeRefusal } = entity;
    dto.closeRequest = closeRequest
      ? { ...closeRequest, requestedAt: closeRequest.requestedAt.toISOString() }
      : null;
    dto.closeRefusal = closeRefusal ? { ...closeRefusal } : null;
    dto.decision = this.decisionToResponse(entity.pendingDecision);
    dto.agentReport = entity.agentReport ? { ...entity.agentReport } : null;
    dto.notice = entity.notice
      ? { ...entity.notice, at: new Date(entity.notice.at).toISOString() }
      : null;
    // Retired checkouts are left out: the console renders what is on disk, and the
    // row survives only so its directory name is never reissued.
    dto.checkouts = entity.liveCheckouts.map((checkout) =>
      SessionCheckoutResponseMapper.toResponse(checkout),
    );
    dto.cloud = entity.cloudRun ? SessionCloudRunResponseMapper.toResponse(entity.cloudRun) : null;
    dto.hidden = entity.hidden;
    dto.botId = entity.botId;
    dto.parentSessionId = entity.parentSessionId;
    dto.unreadReport = entity.unreadReportHash;
    dto.lastReport = entity.lastReport
      ? { ...entity.lastReport, at: entity.lastReport.at.toISOString() }
      : null;
    dto.lastActivityAt = entity.lastActivityAt?.toISOString() ?? null;
    dto.muted = options.muted;
    const unattended = options.muted
      ? null
      : entity.unattended(options.unattendedAfterMinutes, now);
    dto.unattended = unattended ? { ...unattended, since: unattended.since.toISOString() } : null;
    return dto;
  }

  decisionToResponse(decision: SessionDecision | null): SessionDecisionResponseDto | null {
    if (!decision) return null;
    if (decision.kind === 'permission') {
      return { ...decision, options: decision.options.map(({ label }) => ({ label })) };
    }
    return {
      ...decision,
      questions: decision.questions.map((q) => ({
        ...q,
        options: q.options.map(({ label, description }) => ({ label, description })),
      })),
    };
  }
}
