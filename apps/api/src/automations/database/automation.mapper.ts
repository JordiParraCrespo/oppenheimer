import { Injectable } from '@nestjs/common';
import { knownScopes } from '@oppenheimer/shared';
import {
  AUTOMATION_OVERLAP_POLICIES,
  AUTOMATION_PAUSED_REASONS,
  type AutomationOverlapPolicy,
  type AutomationPausedReason,
} from '@oppenheimer/shared/automations';
import { oneOf, recordOf } from '@oppenheimer/shared/json';
import { AutomationEntity } from '../domain/automation.entity';
import type { AutomationRepository, AutomationTarget } from '../domain/automation.types';
import { storedPlaceOf } from '../domain/stored-automation.policy';
import type { AutomationOrmEntity } from './automation.orm-entity';
import type { AutomationRevisionOrmEntity } from './automation-revision.orm-entity';
import { AutomationTriggerMapper } from './automation-trigger.mapper';
import type { AutomationTriggerOrmEntity } from './automation-trigger.orm-entity';

/** The id its kind of automation runs on. */
function held<Id extends string>(id: Id | null, what: string): Id {
  // allow(plain-error): the table's CHECK holds the column each kind needs, so no stored row gets here
  if (id === null) throw new Error(`An automation has no ${what}`);
  return id;
}

/**
 * The automation aggregate between its rows: the automation, its current
 * revision and its triggers (`AutomationTriggerMapper`). Stored json is
 * narrowed once, here: a value this build does not know reads as the safest
 * one rather than throwing on somebody's list.
 */
@Injectable()
export class AutomationMapper {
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
        botId: held(record.botId, 'bot'),
        credentialScopes: Array.isArray(record.credentialScopes)
          ? knownScopes(record.credentialScopes)
          : null,
        revision: { kind: 'bot', ...common },
      };
    }
    const repositories: AutomationRepository[] = Array.isArray(revision.repositories)
      ? revision.repositories.map((item) => {
          const repository = recordOf(item);
          return {
            installationId: String(repository.installationId ?? ''),
            githubRepoId: String(repository.githubRepoId ?? ''),
            fullName: String(repository.fullName ?? ''),
          };
        })
      : [];
    return {
      kind: 'session',
      projectId: held(record.projectId, 'project'),
      revision: {
        kind: 'session',
        ...common,
        place: storedPlaceOf(revision.place),
        hostId: revision.hostId,
        agent: String(revision.agent),
        model: revision.model,
        permission: revision.permission === 'full' ? 'full' : 'auto',
        effort: revision.effort,
        repositories,
      },
    };
  }

  toRecord(entity: AutomationEntity): AutomationOrmEntity {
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
      createdAt: entity.createdAt,
      updatedAt: entity.updatedAt,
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

  revisionToRecord(entity: AutomationEntity): AutomationRevisionOrmEntity {
    const { revision } = entity.target;
    const common = {
      id: revision.id,
      organizationId: entity.organizationId,
      automationId: entity.id,
      number: revision.number,
      prompt: revision.prompt,
      createdByUserId: revision.createdByUserId,
      createdAt: revision.createdAt,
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
}
