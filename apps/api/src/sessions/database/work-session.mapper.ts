import { Injectable } from '@nestjs/common';
import type { PersistenceMapper } from '@oppenheimer/backend-ddd';
import {
  launchPermissionFor,
  readAgentReport,
  readDecision,
  readNotice,
  readSharedFiles,
  readWatchedPulls,
  type SessionAgent,
  type SessionFold,
} from '../domain/session-state.policy';
import { SESSION_ORIGINS } from '../domain/transcript/session-turn.policy';
import { WorkSessionEntity } from '../domain/work-session.entity';
import { SessionCheckoutMapper } from './session-checkout.mapper';
import type { SessionCheckoutOrmEntity } from './session-checkout.orm-entity';
import { SessionCloudRunMapper } from './session-cloud-run.mapper';
import type { SessionCloudRunOrmEntity } from './session-cloud-run.orm-entity';
import { WorkSessionOrmEntity } from './work-session.orm-entity';

/**
 * The session's root row across the boundary, and the aggregate assembled from
 * it: its checkouts and its cloud run each cross with their own mapper
 * (`SessionCheckoutMapper`, `SessionCloudRunMapper`), as do its turns and its
 * log entries (`SessionTurnMapper`, `WorkSessionEventMapper`), which the
 * repository reads apart from the session.
 */
@Injectable()
export class WorkSessionMapper
  implements PersistenceMapper<WorkSessionEntity, WorkSessionOrmEntity>
{
  toPersistence(entity: WorkSessionEntity): WorkSessionOrmEntity {
    const record = new WorkSessionOrmEntity();
    record.id = entity.id;
    record.organizationId = entity.organizationId;
    record.projectId = entity.projectId;
    record.createdByUserId = entity.createdByUserId;
    record.hostId = entity.hostId;
    record.name = entity.name;
    record.nameSource = entity.nameSource;
    record.slug = entity.slug;
    record.agent = entity.agent;
    record.place = entity.place;
    record.folderPath = entity.folderPath;
    record.idempotencyKey = entity.idempotencyKey;
    record.origin = entity.origin;
    record.botId = entity.botId;
    record.parentSessionId = entity.parentSessionId;
    record.childOptions = entity.childOptions;
    const fold = entity.fold;
    record.state = fold.state;
    record.stateSeq = fold.stateSeq;
    record.agentSessionId = fold.agentSessionId;
    record.lastEventAt = fold.lastEventAt;
    record.stoppedAt = fold.stoppedAt;
    record.stopOwedSince = fold.stopOwedSince;
    record.cwdCheckoutId = fold.cwdCheckoutId;
    record.lastObservedState = fold.lastObservedState;
    record.observedSince = fold.observedSince;
    record.reportHash = fold.reportHash;
    record.reportAt = fold.reportAt;
    record.ackedReportHash = fold.ackedReportHash;
    record.lastActivityAt = fold.lastActivityAt;
    record.lastActivitySeq = fold.lastActivitySeq;
    record.launchModel = fold.launch.model;
    record.launchPermission = fold.launch.permission;
    record.launchEffort = fold.launch.effort;
    record.launchEnvironment = fold.launch.environment;
    record.launchTeleport = fold.launch.teleport;
    record.launchRemoteProject = fold.launch.remoteProject;
    record.closeRequestedAt = fold.closeRequest?.requestedAt ?? null;
    record.closeAcceptsUnpushedWork = fold.closeRequest?.acceptUnpushedWork ?? false;
    record.closeRefusalCode = fold.closeRefusal?.code ?? null;
    record.closeRefusalDetail = fold.closeRefusal?.detail ?? null;
    record.pendingDecision = fold.pendingDecision;
    record.agentReport = fold.agentReport;
    record.notice = fold.notice;
    record.watchedPulls = fold.watchedPulls;
    record.sharedFiles = fold.sharedFiles;
    record.hidden = fold.hidden;
    return record;
  }

  toDomain(
    record: WorkSessionOrmEntity,
    checkouts: SessionCheckoutOrmEntity[] = [],
    cloudRun: SessionCloudRunOrmEntity | null = null,
  ): WorkSessionEntity {
    const session = WorkSessionEntity.create({
      id: record.id,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      props: {
        organizationId: record.organizationId,
        createdByUserId: record.createdByUserId,
        hostId: record.hostId,
        slug: record.slug,
        agent: record.agent as SessionAgent,
        // The row's CHECKs hold the place and the folder to each other.
        place: record.place,
        folderPath: record.folderPath,
        idempotencyKey: record.idempotencyKey,
        checkouts: [],
        cloudRun: cloudRun ? SessionCloudRunMapper.toDomain(cloudRun) : null,
        origin: (SESSION_ORIGINS as readonly string[]).includes(record.origin)
          ? record.origin
          : 'person',
        botId: record.botId,
        parentSessionId: record.parentSessionId,
        childOptions: record.childOptions,
        // Loaded by the repository when it folds, under the row lock.
        latestTurn: null,
        ...this.foldOf(record),
        // After the fold: on a row the listed project is never null.
        projectId: record.projectId,
      },
    });
    for (const checkout of checkouts)
      session.attachCheckout(SessionCheckoutMapper.toDomain(checkout));
    return session;
  }

  /**
   * The projection as a value, read back whole: the repository re-seats an
   * aggregate on it under the row lock, and a field missing there is a column
   * the fold silently stops maintaining.
   */
  foldOf(record: WorkSessionOrmEntity): SessionFold {
    return {
      state: record.state,
      stateSeq: record.stateSeq,
      agentSessionId: record.agentSessionId,
      lastEventAt: record.lastEventAt,
      stoppedAt: record.stoppedAt,
      stopOwedSince: record.stopOwedSince,
      name: record.name,
      nameSource: record.nameSource,
      cwdCheckoutId: record.cwdCheckoutId,
      lastObservedState: record.lastObservedState,
      observedSince: record.observedSince,
      reportHash: record.reportHash,
      reportAt: record.reportAt,
      ackedReportHash: record.ackedReportHash,
      lastActivityAt: record.lastActivityAt,
      lastActivitySeq: record.lastActivitySeq,
      launch: {
        model: record.launchModel,
        permission: launchPermissionFor(
          record.agent,
          record.launchPermission,
          record.launchRemoteProject,
        ),
        effort: record.launchEffort,
        environment: record.launchEnvironment,
        teleport: record.launchTeleport,
        remoteProject: record.launchRemoteProject,
      },
      projectId: record.projectId,
      closeRequest: record.closeRequestedAt
        ? {
            requestedAt: record.closeRequestedAt,
            acceptUnpushedWork: record.closeAcceptsUnpushedWork,
          }
        : null,
      closeRefusal: record.closeRefusalCode
        ? { code: record.closeRefusalCode, detail: record.closeRefusalDetail }
        : null,
      pendingDecision: readDecision(record.pendingDecision),
      agentReport: readAgentReport(record.agentReport),
      notice: readNotice(record.notice),
      watchedPulls: readWatchedPulls(record.watchedPulls),
      sharedFiles: readSharedFiles(record.sharedFiles),
      hidden: record.hidden,
    };
  }
}
