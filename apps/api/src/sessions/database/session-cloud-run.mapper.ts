import { SessionCloudRunEntity } from '../domain/cloud/session-cloud-run.entity';
import { SessionCloudRunOrmEntity } from './session-cloud-run.orm-entity';

/**
 * A cloud session's vendor half and its `session_cloud_run` row. A member of the session aggregate, so `WorkSessionMapper`
 * assembles it into the session and `SessionCloudRunRepository` writes it.
 */
export class SessionCloudRunMapper {
  static toPersistence(entity: SessionCloudRunEntity): SessionCloudRunOrmEntity {
    const record = new SessionCloudRunOrmEntity();
    record.sessionId = entity.sessionId;
    record.organizationId = entity.organizationId;
    record.provider = entity.provider;
    record.externalId = entity.externalId;
    record.url = entity.url;
    record.repositoryUrl = entity.repositoryUrl;
    record.latestRunId = entity.latestRunId;
    record.status = entity.status;
    record.branch = entity.branch;
    record.pullRequestUrl = entity.pullRequestUrl;
    record.summary = entity.summary;
    record.syncedAt = entity.syncedAt;
    return record;
  }

  static toDomain(record: SessionCloudRunOrmEntity): SessionCloudRunEntity {
    return SessionCloudRunEntity.create({
      id: record.sessionId,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      props: {
        organizationId: record.organizationId,
        provider: record.provider,
        externalId: record.externalId,
        url: record.url,
        repositoryUrl: record.repositoryUrl,
        latestRunId: record.latestRunId,
        status: record.status,
        branch: record.branch,
        pullRequestUrl: record.pullRequestUrl,
        summary: record.summary,
        syncedAt: record.syncedAt,
      },
    });
  }
}
