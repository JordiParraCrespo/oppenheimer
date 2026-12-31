import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { UserId } from '@oppenheimer/shared';
import { None, type Option, Some } from 'oxide.ts';
import { Repository } from 'typeorm';
import { GithubUserGrantOrmEntity } from './github-user-grant.orm-entity';
import type {
  GithubUserGrantRecord,
  GithubUserGrantRepositoryPort,
} from './github-user-grant.repository.port';

@Injectable()
export class GithubUserGrantRepository implements GithubUserGrantRepositoryPort {
  constructor(
    @InjectRepository(GithubUserGrantOrmEntity)
    private readonly repository: Repository<GithubUserGrantOrmEntity>,
  ) {}

  async findByUserId(userId: UserId): Promise<Option<GithubUserGrantRecord>> {
    const record = await this.repository.findOne({ where: { userId } });
    return record ? Some(toRecord(record)) : None;
  }

  async upsert(grant: GithubUserGrantRecord): Promise<void> {
    await this.repository.upsert(
      { ...grant, githubUserId: String(grant.githubUserId) },
      { conflictPaths: ['userId'] },
    );
  }

  async replace(read: GithubUserGrantRecord, refreshed: GithubUserGrantRecord): Promise<boolean> {
    const { accessTokenSealed, accessExpiresAt, refreshTokenSealed, refreshExpiresAt } = refreshed;
    const result = await this.repository.update(sameGrant(read), {
      accessTokenSealed,
      accessExpiresAt,
      refreshTokenSealed,
      refreshExpiresAt,
    });
    return result.affected === 1;
  }

  async drop(read: GithubUserGrantRecord): Promise<void> {
    await this.repository.delete(sameGrant(read));
  }
}

/** The row while it holds the grant that was read: every sealing of a token is its own bytes. */
function sameGrant({ userId, accessTokenSealed }: GithubUserGrantRecord) {
  return { userId, accessTokenSealed };
}

function toRecord(record: GithubUserGrantOrmEntity): GithubUserGrantRecord {
  return {
    userId: record.userId,
    githubUserId: Number(record.githubUserId),
    login: record.login,
    accessTokenSealed: record.accessTokenSealed,
    accessExpiresAt: record.accessExpiresAt,
    refreshTokenSealed: record.refreshTokenSealed,
    refreshExpiresAt: record.refreshExpiresAt,
  };
}
