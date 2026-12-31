import { Injectable } from '@nestjs/common';
import type { PersistenceMapper } from '@oppenheimer/backend-ddd';
import { ArgumentInvalidException } from '@oppenheimer/backend-ddd';
import {
  type AccountType,
  GithubInstallationEntity,
  type RepositorySelection,
} from '../domain/github-installation.entity';
import { GithubInstallationOrmEntity } from './github-installation.orm-entity';

/** GitHub only ever reports these two; anything else is a selected install. */
function asRepositorySelection(value: string): RepositorySelection {
  return value === 'all' ? 'all' : 'selected';
}

/**
 * The column is a `varchar` with a check constraint, so only these two can be in
 * it. Reading anything else means the constraint was dropped, and refusing here
 * is better than carrying a value the domain says cannot exist.
 */
function asAccountType(value: string): AccountType {
  if (value === 'User' || value === 'Organization') return value;
  throw new ArgumentInvalidException(`Unknown GitHub account type "${value}"`);
}

@Injectable()
export class GithubInstallationMapper
  implements PersistenceMapper<GithubInstallationEntity, GithubInstallationOrmEntity>
{
  toPersistence(entity: GithubInstallationEntity): GithubInstallationOrmEntity {
    const record = new GithubInstallationOrmEntity();
    record.id = entity.id;
    record.organizationId = entity.organizationId;
    record.githubInstallationId = String(entity.githubInstallationId);
    record.accountLogin = entity.accountLogin;
    record.accountType = entity.accountType;
    record.repositorySelection = entity.repositorySelection;
    record.installedByUserId = entity.installedByUserId;
    record.suspendedAt = entity.suspendedAt;
    record.deletedAt = entity.deletedAt;
    record.createdAt = entity.createdAt;
    record.updatedAt = entity.updatedAt;
    return record;
  }

  toDomain(record: GithubInstallationOrmEntity): GithubInstallationEntity {
    return GithubInstallationEntity.create({
      id: record.id,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      props: {
        organizationId: record.organizationId,
        githubInstallationId: Number(record.githubInstallationId),
        accountLogin: record.accountLogin,
        accountType: asAccountType(record.accountType),
        repositorySelection: asRepositorySelection(record.repositorySelection),
        installedByUserId: record.installedByUserId,
        suspendedAt: record.suspendedAt,
        deletedAt: record.deletedAt,
      },
    });
  }
}
