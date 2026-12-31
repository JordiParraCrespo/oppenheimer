import { Injectable } from '@nestjs/common';
import { toPageMeta } from '@oppenheimer/backend-core';
import type { Paginated } from '@oppenheimer/backend-ddd';
import type { AutomationPermission } from '@oppenheimer/shared/automations';
import { botTargetOf } from '../application/routines/bot-target.policy';
import { sessionTargetOf } from '../application/session-target.policy';
import type { RoutineWebhookView } from '../database/automation-webhook.repository.port';
import type { AutomationEntity } from '../domain/automation.entity';
import type { SessionRevisionProps } from '../domain/automation.types';
import type {
  AutomationListing,
  AutomationPage,
  AutomationRunDigest,
  BotRoutineListing,
} from '../domain/automation-read.types';
import { automationStatusOf } from '../domain/automation-status.policy';
import {
  AutomationRepositoryResponseDto,
  AutomationResponseDto,
  AutomationRevisionResponseDto,
} from './automation.response.dto';
import type {
  AutomationPageResponseDto,
  BotRoutinePageResponseDto,
  RoutinePageResponseDto,
} from './automation-page.response.dto';
import { AutomationRunResponseMapper } from './automation-run-response.mapper';
import { AutomationTriggerResponseMapper } from './automation-trigger-response.mapper';
import { BotRoutineResponseDto } from './bot-routine.response.dto';
import { RoutineWebhookResponseMapper } from './routine-webhook-response.mapper';

/** The page of a list that was asked for. */
type PageAsked = Pick<Paginated<unknown>, 'page' | 'limit'>;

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

  /** A page of the automations list, each as its viewer reads it, with the pills' counts and the facets. */
  toPageResponse(
    listing: AutomationPage,
    viewerId: string,
    { page, limit }: PageAsked,
  ): AutomationPageResponseDto {
    return {
      data: listing.automations.map((automation) =>
        this.toResponse(automation, viewerId, listing.digests.get(automation.id)),
      ),
      meta: toPageMeta({ count: listing.total, page, limit }),
      counts: listing.counts,
      facets: listing.facets,
    };
  }

  /** A page of every bot's routines, with the pills' counts and the facets. */
  toRoutinePageResponse(
    listing: AutomationPage,
    { page, limit }: PageAsked,
  ): RoutinePageResponseDto {
    return {
      data: this.routinesOf(listing),
      meta: toPageMeta({ count: listing.total, page, limit }),
      counts: listing.counts,
      facets: listing.facets,
    };
  }

  /** A page of one bot's routines. */
  toBotRoutinePageResponse(
    listing: BotRoutineListing,
    { page, limit }: PageAsked,
  ): BotRoutinePageResponseDto {
    return {
      data: this.routinesOf(listing),
      meta: toPageMeta({ count: listing.total, page, limit }),
    };
  }

  private routinesOf(listing: AutomationListing): BotRoutineResponseDto[] {
    return listing.automations.map((routine) =>
      this.toRoutineResponse(
        routine,
        listing.digests.get(routine.id),
        listing.webhooks?.get(routine.id) ?? null,
      ),
    );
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
