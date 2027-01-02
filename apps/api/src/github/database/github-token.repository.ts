import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { uniqueViolationOf } from '@oppenheimer/backend-ddd/persistence';
import type { UserId } from '@oppenheimer/shared';
import { None, type Option, Some } from 'oxide.ts';
import { Repository } from 'typeorm';
import {
  byInstant,
  type ListPage,
  type ListPageRequest,
  readListPage,
} from '../../config/list-page';
import { GithubTokenOrmEntity } from './github-token.orm-entity';
import type {
  GithubTokenCheck,
  GithubTokenPinRecord,
  GithubTokenRecord,
  GithubTokenRepositoryPort,
} from './github-token.repository.port';
import { GithubTokenPinOrmEntity } from './github-token-pin.orm-entity';

const LABEL_KEY = 'UQ_github_token_user_label';

const TOKENS_ORDER = byInstant('token', 'ASC');

@Injectable()
export class GithubTokenRepository implements GithubTokenRepositoryPort {
  constructor(
    @InjectRepository(GithubTokenOrmEntity)
    private readonly tokens: Repository<GithubTokenOrmEntity>,
    @InjectRepository(GithubTokenPinOrmEntity)
    private readonly pins: Repository<GithubTokenPinOrmEntity>,
  ) {}

  async findOwn(userId: UserId): Promise<GithubTokenRecord[]> {
    const rows = await this.tokens.find({ where: { userId }, order: { createdAt: 'ASC' } });
    return rows.map(toRecord);
  }

  findOwnPage(userId: UserId, page: ListPageRequest): Promise<ListPage<GithubTokenRecord>> {
    // IDX_github_token_user_created.
    const query = this.tokens
      .createQueryBuilder('token')
      .where('token.userId = :userId', { userId });
    return readListPage(query, TOKENS_ORDER, page, toRecord);
  }

  async findOneOwn(userId: UserId, id: string): Promise<Option<GithubTokenRecord>> {
    const row = await this.tokens.findOne({ where: { userId, id } });
    return row ? Some(toRecord(row)) : None;
  }

  async insert(
    token: Omit<GithubTokenRecord, 'id' | 'createdAt' | 'refusedAt'>,
  ): Promise<{ id: string } | 'label_taken'> {
    try {
      const record = this.tokens.create({
        ...token,
        githubUserId: String(token.githubUserId),
        refusedAt: null,
      });
      // The insert writes the id the database gave back into the record.
      await this.tokens.insert(record);
      return { id: record.id };
    } catch (error) {
      if (uniqueViolationOf(error) === LABEL_KEY) return 'label_taken';
      throw error;
    }
  }

  async relabel(userId: UserId, id: string, label: string): Promise<boolean | 'label_taken'> {
    try {
      const result = await this.tokens.update({ userId, id }, { label });
      return result.affected === 1;
    } catch (error) {
      if (uniqueViolationOf(error) === LABEL_KEY) return 'label_taken';
      throw error;
    }
  }

  async recordCheck(userId: UserId, id: string, check: GithubTokenCheck): Promise<boolean> {
    const result = await this.tokens.update(
      { userId, id },
      { ...check, githubUserId: String(check.githubUserId), refusedAt: null },
    );
    return result.affected === 1;
  }

  async recordRefusal(userId: UserId, id: string, at: Date): Promise<void> {
    await this.tokens.update({ userId, id }, { refusedAt: at });
  }

  async delete(userId: UserId, id: string): Promise<boolean> {
    const result = await this.tokens.delete({ userId, id });
    return result.affected === 1;
  }

  async findPins(userId: UserId): Promise<GithubTokenPinRecord[]> {
    const rows = await this.pins.find({ where: { userId } });
    return rows.map((row) => ({ githubRepoId: Number(row.githubRepoId), tokenId: row.tokenId }));
  }

  async pin(userId: UserId, pin: GithubTokenPinRecord): Promise<void> {
    await this.pins.upsert(
      { userId, githubRepoId: String(pin.githubRepoId), tokenId: pin.tokenId },
      { conflictPaths: ['userId', 'githubRepoId'] },
    );
  }

  async unpin(userId: UserId, githubRepoId: number): Promise<void> {
    await this.pins.delete({ userId, githubRepoId: String(githubRepoId) });
  }
}

function toRecord(row: GithubTokenOrmEntity): GithubTokenRecord {
  return {
    id: row.id,
    userId: row.userId,
    label: row.label,
    kind: row.kind,
    githubUserId: Number(row.githubUserId),
    login: row.login,
    tokenSealed: row.tokenSealed,
    scopes: row.scopes,
    expiresAt: row.expiresAt,
    repositories: row.repositories,
    stoppedShort: row.stoppedShort,
    checkedAt: row.checkedAt,
    refusedAt: row.refusedAt,
    createdAt: row.createdAt,
  };
}
