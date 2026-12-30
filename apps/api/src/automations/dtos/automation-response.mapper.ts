import { Injectable } from '@nestjs/common';
import type { AutomationPermission } from '@oppenheimer/shared/automations';
import { botTargetOf } from '../application/routines/bot-target.policy';
import { sessionTargetOf } from '../application/session-target.policy';
import type { RoutineWebhookView } from '../database/automation-webhook.repository.port';
import type { AutomationEntity } from '../domain/automation.entity';
import type { SessionRevisionProps } from '../domain/automation.types';
import type { AutomationRunDigest } from '../domain/automation-read.types';
import { automationStatusOf } from '../domain/automation-status.policy';
import {
  AutomationRepositoryResponseDto,
  AutomationResponseDto,
  AutomationRevisionResponseDto,
} from './automation.response.dto';
import { AutomationRunResponseMapper } from './automation-run-response.mapper';
import { AutomationTriggerResponseMapper } from './automation-trigger-response.mapper';
import { BotRoutineResponseDto } from './bot-routine.response.dto';
import { RoutineWebhookResponseMapper } from './routine-webhook-response.mapper';

/** An automation as the console reads it, and a bot's routine as its Routines tab does. */
@Injectable()
export class AutomationResponseMapper {
  constructor(private readonly runs: AutomationRunResponseMapper) {}

  toResponse(
    entity: AutomationEntity,
    viewerId: string,
    digest: AutomationRunDigest | undefined,
  ): AutomationResponseDto {
    const dto = new AutomationResponseDto();
    dto.id = entity.id;
    dto.organizationId = entity.organizationId;
    const target = sessionTargetOf(entity);
    dto.projectId = target.projectId;
    dto.ownerUserId = entity.ownerUserId;
    dto.ownedByMe = entity.ownerUserId === viewerId;
    dto.name = entity.name;
    dto.status = automationStatusOf(entity, digest);
    dto.pausedAt = entity.pausedAt?.toISOString() ?? null;
    dto.pausedReason = entity.pausedReason;
    dto.nextRunAt = entity.isPaused ? null : (entity.nextRunAt()?.toISOString() ?? null);
    dto.revision = this.revisionToResponse(target.revision);
    dto.triggers = entity.triggers.map((trigger) =>
      AutomationTriggerResponseMapper.toResponse(trigger),
    );
    dto.overlap = entity.overlap;
    dto.maxRunsPerHour = entity.maxRunsPerHour;
    dto.version = entity.version;
    dto.runCount = digest?.runCount ?? 0;
    dto.lastRuns = (digest?.lastRuns ?? []).map((run) => this.runs.toSummary(run));
    dto.createdAt = entity.createdAt.toISOString();
    dto.updatedAt = entity.updatedAt.toISOString();
    return dto;
  }

  /** A bot's routine as its Routines tab reads it: a prompt and when, no host or project. */
  toRoutineResponse(
    entity: AutomationEntity,
    digest: AutomationRunDigest | undefined,
    webhook: RoutineWebhookView | null,
  ): BotRoutineResponseDto {
    const dto = new BotRoutineResponseDto();
    dto.id = entity.id;
    dto.botId = botTargetOf(entity).botId;
    dto.name = entity.name;
    dto.prompt = entity.revision.prompt;
    dto.status = automationStatusOf(entity, digest);
    dto.pausedReason = entity.pausedReason;
    dto.nextRunAt = entity.isPaused ? null : (entity.nextRunAt()?.toISOString() ?? null);
    dto.triggers = entity.triggers.map((trigger) =>
      AutomationTriggerResponseMapper.toResponse(trigger),
    );
    const [last] = digest?.lastRuns ?? [];
    dto.lastRun = last ? this.runs.toSummary(last) : null;
    dto.recentRuns = (digest?.lastRuns ?? []).map((run) => this.runs.toRoutineRun(run));
    dto.webhook = webhook ? RoutineWebhookResponseMapper.toResponse(webhook) : null;
    dto.createdAt = entity.createdAt.toISOString();
    dto.updatedAt = entity.updatedAt.toISOString();
    return dto;
  }

  private revisionToResponse(revision: SessionRevisionProps): AutomationRevisionResponseDto {
    const dto = new AutomationRevisionResponseDto();
    dto.id = revision.id;
    dto.number = revision.number;
    dto.place = revision.place;
    dto.hostId = revision.hostId;
    dto.agent = revision.agent;
    dto.model = revision.model;
    dto.permission = revision.permission as AutomationPermission;
    dto.effort = revision.effort;
    dto.prompt = revision.prompt;
    dto.repositories = revision.repositories.map((repository) => {
      const row = new AutomationRepositoryResponseDto();
      row.installationId = repository.installationId;
      row.githubRepoId = repository.githubRepoId;
      row.fullName = repository.fullName;
      return row;
    });
    dto.createdAt = revision.createdAt.toISOString();
    return dto;
  }
}
