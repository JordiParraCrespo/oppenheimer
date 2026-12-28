import { Injectable } from '@nestjs/common';
import { SCOPES, type Scope } from '@oppenheimer/shared';
import {
  AUTOMATION_OVERLAP_POLICIES,
  AUTOMATION_PAUSED_REASONS,
  AUTOMATION_PLACES,
  type AutomationOverlapPolicy,
  type AutomationPausedReason,
  type AutomationPermission,
  type AutomationPlace,
} from '@oppenheimer/shared/automations';
import { botTargetOf } from './application/routines/bot-target.policy';
import { sessionTargetOf } from './application/session-target.policy';
import { AutomationRunMapper } from './automation-run.mapper';
import { AutomationTriggerMapper } from './automation-trigger.mapper';
import type { AutomationOrmEntity } from './database/automation.orm-entity';
import type { AutomationRevisionOrmEntity } from './database/automation-revision.orm-entity';
import type { AutomationTriggerOrmEntity } from './database/automation-trigger.orm-entity';
import type { RoutineWebhookView } from './database/automation-webhook.repository.port';
import { AutomationEntity } from './domain/automation.entity';
import type {
  AutomationRepository,
  AutomationTarget,
  SessionRevisionProps,
} from './domain/automation.types';
import type { AutomationRunDigest } from './domain/automation-read.types';
import {
  AutomationRepositoryResponseDto,
  AutomationResponseDto,
  AutomationRevisionResponseDto,
} from './dtos/automation.response.dto';
import { BotRoutineResponseDto } from './dtos/bot-routine.response.dto';
import { asRecord, oneOf } from './infrastructure/stored-json.util';
import { RoutineWebhookMapper } from './routine-webhook.mapper';

/**
 * The automation aggregate between its rows — the automation, its current
 * revision, its triggers (`AutomationTriggerMapper`) — and the response the
 * console reads. Stored json is narrowed once, here: a value this build does
 * not know reads as the safest one rather than throwing on somebody's list.
 */
@Injectable()
export class AutomationMapper {
  constructor(private readonly runs: AutomationRunMapper) {}

  toDomain(
    record: AutomationOrmEntity,
    revision: AutomationRevisionOrmEntity,
    triggers: AutomationTriggerOrmEntity[],
  ): AutomationEntity {
    return AutomationEntity.create({
      id: record.id,
      createdAt: new Date(record.createdAt),
      updatedAt: new Date(record.updatedAt),
      props: {
        organizationId: record.organizationId,
        target: this.targetToDomain(record, revision),
        ownerUserId: record.ownerUserId,
        name: record.name,
        triggers: triggers
          .slice()
          .sort((a, b) => a.position - b.position)
          .map((trigger) => AutomationTriggerMapper.toDomain(trigger)),
        pausedAt: record.pausedAt ? new Date(record.pausedAt) : null,
        pausedReason: oneOf<AutomationPausedReason>(AUTOMATION_PAUSED_REASONS, record.pausedReason),
        deletedAt: record.deletedAt ? new Date(record.deletedAt) : null,
        overlap: oneOf<AutomationOverlapPolicy>(AUTOMATION_OVERLAP_POLICIES, record.overlap),
        maxRunsPerHour: record.maxRunsPerHour,
        version: record.version,
      },
    });
  }

  /**
   * What the automation's runs start, read from its `runTarget` column: the
   * row says which kind it is, and the CHECK constraints hold the columns
   * each kind needs, so the revision's shape follows the kind and is never
   * guessed from which columns are empty.
   */
  targetToDomain(
    record: AutomationOrmEntity,
    revision: AutomationRevisionOrmEntity,
  ): AutomationTarget {
    const common = {
      id: revision.id,
      number: revision.number,
      prompt: revision.prompt,
      createdByUserId: revision.createdByUserId,
      createdAt: new Date(revision.createdAt),
    };
    if (record.runTarget === 'bot') {
      return {
        kind: 'bot',
        botId: String(record.botId),
        credentialScopes: Array.isArray(record.credentialScopes)
          ? record.credentialScopes.filter((scope): scope is Scope =>
              (SCOPES as readonly string[]).includes(scope),
            )
          : null,
        revision: { kind: 'bot', ...common },
      };
    }
    const repositories: AutomationRepository[] = Array.isArray(revision.repositories)
      ? revision.repositories.map((item) => {
          const repository = asRecord(item);
          return {
            installationId: String(repository.installationId ?? ''),
            githubRepoId: String(repository.githubRepoId ?? ''),
            fullName: String(repository.fullName ?? ''),
          };
        })
      : [];
    return {
      kind: 'session',
      projectId: String(record.projectId),
      revision: {
        kind: 'session',
        ...common,
        place: oneOf<AutomationPlace>(AUTOMATION_PLACES, revision.place) ?? 'host',
        hostId: revision.hostId,
        agent: String(revision.agent),
        model: revision.model,
        permission: revision.permission === 'full' ? 'full' : 'auto',
        effort: revision.effort,
        repositories,
      },
    };
  }

  toRecord(entity: AutomationEntity): Omit<AutomationOrmEntity, 'createdAt' | 'updatedAt'> {
    return {
      id: entity.id,
      organizationId: entity.organizationId,
      ...this.targetToRecord(entity.target),
      ownerUserId: entity.ownerUserId,
      name: entity.name,
      currentRevisionId: entity.revision.id,
      pausedAt: entity.pausedAt,
      pausedReason: entity.pausedReason,
      deletedAt: entity.deletedAt,
      overlap: entity.overlap,
      maxRunsPerHour: entity.maxRunsPerHour,
      version: entity.version,
    };
  }

  /** The target's own columns: a routine has no project, a session automation no bot. */
  private targetToRecord(
    target: AutomationTarget,
  ): Pick<AutomationOrmEntity, 'projectId' | 'runTarget' | 'botId' | 'credentialScopes'> {
    return target.kind === 'bot'
      ? {
          projectId: null,
          runTarget: 'bot',
          botId: target.botId,
          credentialScopes: target.credentialScopes ? [...target.credentialScopes] : null,
        }
      : { projectId: target.projectId, runTarget: 'session', botId: null, credentialScopes: null };
  }

  revisionToRecord(entity: AutomationEntity): Omit<AutomationRevisionOrmEntity, 'createdAt'> {
    const { revision } = entity.target;
    const common = {
      id: revision.id,
      organizationId: entity.organizationId,
      automationId: entity.id,
      number: revision.number,
      prompt: revision.prompt,
      createdByUserId: revision.createdByUserId,
    };
    if (revision.kind === 'bot') {
      return {
        ...common,
        place: 'host',
        hostId: null,
        agent: null,
        model: null,
        permission: 'auto',
        effort: null,
        repositories: [],
      };
    }
    return {
      ...common,
      place: revision.place,
      hostId: revision.hostId,
      agent: revision.agent,
      model: revision.model,
      permission: revision.permission,
      effort: revision.effort,
      repositories: revision.repositories,
    };
  }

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
    dto.status = digest?.running ? 'running' : entity.isPaused ? 'paused' : 'active';
    dto.pausedAt = entity.pausedAt;
    dto.pausedReason = entity.pausedReason;
    dto.nextRunAt = entity.isPaused ? null : entity.nextRunAt();
    dto.revision = this.revisionToResponse(target.revision);
    dto.triggers = entity.triggers.map((trigger) => AutomationTriggerMapper.toResponse(trigger));
    dto.overlap = entity.overlap;
    dto.maxRunsPerHour = entity.maxRunsPerHour;
    dto.version = entity.version;
    dto.runCount = digest?.runCount ?? 0;
    dto.lastRuns = (digest?.lastRuns ?? []).map((run) => this.runs.toSummary(run));
    dto.createdAt = entity.createdAt;
    dto.updatedAt = entity.updatedAt;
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
    dto.status = digest?.running ? 'running' : entity.isPaused ? 'paused' : 'active';
    dto.pausedReason = entity.pausedReason;
    dto.nextRunAt = entity.isPaused ? null : entity.nextRunAt();
    dto.triggers = entity.triggers.map((trigger) => AutomationTriggerMapper.toResponse(trigger));
    const [last] = digest?.lastRuns ?? [];
    dto.lastRun = last ? this.runs.toSummary(last) : null;
    dto.recentRuns = (digest?.lastRuns ?? []).map((run) => this.runs.toRoutineRun(run));
    dto.webhook = webhook ? RoutineWebhookMapper.toResponse(webhook) : null;
    dto.createdAt = entity.createdAt;
    dto.updatedAt = entity.updatedAt;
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
    dto.createdAt = revision.createdAt;
    return dto;
  }
}
